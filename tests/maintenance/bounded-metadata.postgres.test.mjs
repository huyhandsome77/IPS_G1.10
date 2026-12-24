import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fixture,budget,save,metadata,proof,end,cal,codec,checklist} from './bounded-metadata.fixture.mjs';
import {RESUME_TABLES,readResumeSnapshot} from '../../prisma/maintenance-resume-deployment-safety.mjs';
const require=createRequire(import.meta.url);

test('Bounded metadata stage12 actual non-owner proof integration',{timeout:600000},async t=>{
  const f=await fixture(),catalogBefore=await readResumeSnapshot(f.owner);const observations=[],performances=[],ranks=[],concurrency=[],checkpoints=[];
  try{
    await t.test('Complete empty future context creates only originating-TX negative proof',async()=>{
      const b=await f.plan({distance:1});
      const answer=await f.assess(b,{inspect:async(session)=>{const result=await end.assessGlobalEnd(session);assert.equal(result.kind,'NO_BLOCKER_IN_COMPLETE_CONTEXT');await end.assertEndCertificate(session,result.certificate);assert.throws(()=>JSON.stringify(result.certificate),{reason:'INCOMPLETE_CONTEXT'});return{kind:result.kind,metrics:result.metrics};}});
      observations.push({case:'empty future',...answer});
    });
    await t.test('No materialized OPEN rows does not hide virtual overdue obligations',async()=>{
      const b=await f.plan({distance:-10}),answer=await f.assess(b);assert.equal(answer.result.kind,'BLOCKER_FOUND');assert.equal(answer.result.reason,'OUTSTANDING_OBLIGATION');observations.push({case:'virtual debt',...answer});
    });
    await t.test('Calendar exhaustion never erases historical debt, including year0001 and far-future year9999',async()=>{
      assert.equal((await f.assess(await f.plan({anchor:'0001-01-01'}))).result.reason,'OUTSTANDING_OBLIGATION');
      assert.equal((await f.assess(await f.plan({anchor:'9999-12-30'}))).result.kind,'NO_BLOCKER_IN_COMPLETE_CONTEXT');
    });
    await t.test('PAUSED retained150 plus365-day virtual skip has exact debt and no cursor progress over gap',async()=>{
      const b=await f.plan({state:'PAUSED',distance:-515}),p=await f.pause(b,cal.addDays(f.today,-365)),op=await f.operation(b,p),answer=await f.assess(b,{purpose:'RESUME',op});
      assert.equal(answer.result.kind,'VERIFIED_RESUME_CONTEXT');assert.equal(answer.result.proof.summary.retainedDebt,150n);assert.equal(answer.result.proof.summary.skipped,365n);assert.equal(answer.result.proof.summary.classifiedThrough,0n);observations.push({case:'retained150 skip365',summary:answer.result.proof.summary,metrics:answer.result.metrics});
      await f.assess(b,{purpose:'RESUME',op,inspect:async session=>{const result=await proof.verifyResumeContext(session);assert.equal(result.kind,'VERIFIED_RESUME_CONTEXT');await proof.assertResumeProof(session,result.proof);for(const fake of [JSON.parse(JSON.stringify(result.proof,(_,v)=>typeof v==='bigint'?v.toString():v)),Object.create(Object.getPrototypeOf(result.proof))])await assert.rejects(proof.assertResumeProof(session,fake),{reason:'INCOMPLETE_CONTEXT'});await assert.rejects(proof.assertResumeProof(session,answer.result.proof),{reason:'SNAPSHOT_DRIFT'});}});
    });
    await t.test('Short pause and retained1000 plus multi-year skipped range are arithmetic, never work generation',async()=>{
      for(const [retained,days]of [[0,2],[1000,3650]]){const b=await f.plan({state:'PAUSED',distance:-(retained+days)}),p=await f.pause(b,cal.addDays(f.today,-days)),op=await f.operation(b,p),answer=await f.assess(b,{purpose:'RESUME',op});assert.equal(answer.result.kind,'VERIFIED_RESUME_CONTEXT');assert.equal(answer.result.proof.summary.retainedDebt,BigInt(retained));assert.equal(answer.result.proof.summary.skipped,BigInt(days));assert.equal(answer.result.proof.summary.classifiedThrough,retained?0n:BigInt(days));performances.push({case:'retained/long virtual',retained,days,metrics:answer.result.metrics,lockTiming:answer.lockTiming});}
    });
    await t.test('Resume stored prefix respects horizon and starts after original generation cursor',async()=>{
      const b=await f.plan({state:'PAUSED',distance:10}),p=await f.period(b,1,'COMPLETED'),z=await f.pause(b,f.today),op=await f.operation(b,z);
      const answer=(await f.assess(b,{purpose:'RESUME',op})).result;assert.equal(answer.kind,'VERIFIED_RESUME_CONTEXT');assert.equal(answer.proof.summary.classifiedThrough,0n);assert.ok(p.dueDate>new Date(cal.addDays(f.today,7)+'T00:00:00Z'));
      const c=await f.plan({state:'PAUSED',distance:-10,cursor:6}),pause=await f.pause(c,cal.addDays(f.today,-4)),operation=await f.operation(c,pause),result=(await f.assess(c,{purpose:'RESUME',op:operation})).result;
      assert.equal(result.kind,'VERIFIED_RESUME_CONTEXT');assert.equal(result.proof.summary.retainedDebt,6n);assert.equal(result.proof.summary.classifiedThrough,10n);
    });
    await t.test('Multiple overlapping/adjacent/same-day pauses preserve union and UTC+7 boundary',async()=>{
      const b=await f.plan({state:'PAUSED',distance:-12});
      for(const [from,through]of [[-10,-7],[-8,-5],[-5,-4],[-3,-3]])await f.pause(b,cal.addDays(f.today,from),cal.addDays(f.today,through));
      const z=await f.pause(b,cal.addDays(f.today,-2)),op=await f.operation(b,z),result=(await f.assess(b,{purpose:'RESUME',op})).result;
      assert.equal(result.kind,'VERIFIED_RESUME_CONTEXT');assert.equal(result.proof.summary.retainedDebt,4n);assert.equal(result.proof.summary.skipped,8n);
      const active=await f.plan({distance:1});await f.owner.$executeRaw`INSERT INTO public.maintenance_pauses(plan_id,paused_at,resumed_at,paused_by,resumed_by,reason)VALUES(${active.plan.id},'2026-01-01T16:59:59.999999Z','2026-01-01T17:00:00.000001Z',${f.actor.id},${f.actor.id},'Synthetic midnight')`;
      await f.assess(active,{inspect:async session=>{const page=await session.pauses(null);assert.equal(page.items[0].from,'2026-01-01');assert.equal(page.items[0].through,'2026-01-02');}});
    });
    await t.test('Missing revisions, wrong rank/owner and inconsistent snapshots never create negative proof',async()=>{
      const wrong=await f.plan({distance:10});await f.period(wrong,1,'COMPLETED',{occurrenceIndex:2});assert.deepEqual((await f.assess(wrong)).result,{kind:'UNKNOWN',reason:'INCONSISTENT_FACTS'});
      const snapshot=await f.plan({distance:10});await f.period(snapshot,1,'COMPLETED',{checklist:[{...checklist[0],label:'Different'}]});assert.equal((await f.assess(snapshot)).result.kind,'UNKNOWN');
      for(const missing of [false,true]){const b=await f.plan({distance:10});await f.period(b,3,'COMPLETED');const r=await f.owner.maintenancePlanRevision.create({data:{planId:b.plan.id,revisionNo:missing?3:2,effectiveSequenceNo:2,firstOccurrenceIndex:2,anchorDate:b.revision.anchorDate,effectiveFrom:new Date(cal.addDays(b.anchor,2)+'T00:00:00Z'),intervalUnit:'DAY',intervalValue:1,checklist,reason:'Synthetic inconsistent chain',createdBy:f.actor.id}});assert.equal((await f.assess({...b,revision:r})).result.kind,'UNKNOWN');}
      const unique=await f.plan({distance:10}),row=await f.period(unique,1);await assert.rejects(f.owner.maintenancePeriod.create({data:{planId:unique.plan.id,assetId:unique.asset.id,revisionId:unique.revision.id,sequenceNo:2,occurrenceIndex:2,periodCode:'BM-DUPLICATE-'+unique.plan.id,dueDate:row.dueDate,status:'OPEN',checklist}}),{code:'P2002'});
      const work=await f.work(row,'UNASSIGNED');await f.owner.maintenanceWork.update({where:{id:work.id},data:{dueDate:new Date(cal.addDays(businessDate(row.dueDate),1)+'T00:00:00Z')}});assert.equal((await f.assess(unique)).result.kind,'UNKNOWN');
      function businessDate(d){return d.toISOString().slice(0,10);}
    });
    await t.test('Keysets cover empty/single/exact/+1/multiple pages with inclusive period boundaries',async()=>{
      for(const n of [0,1,2,3,7]){
        const b=await f.plan({distance:10});await f.populate(b,n);
        await f.assess(b,{limits:{...budget,pageSize:2},inspect:async session=>{
          let cursor=null;const ids=[],coordinates=[];let pages=0;
          do{const p=await session.periods(1n,2147483647n,cursor);assert.ok(p.items.length<=2);assert.equal(p.binding.planId,b.plan.id);for(const row of p.items){ids.push(row.id);coordinates.push(row.sequenceNo);}cursor=p.next;pages++;}while(cursor);
          assert.equal(ids.length,n);assert.equal(new Set(ids).size,n);assert.deepEqual(coordinates,Array.from({length:n},(_,i)=>i+1));
          const p=await session.periods(2n,3n,null);assert.deepEqual(p.items.map(x=>x.sequenceNo),coordinates.filter(x=>x>=2&&x<=3));
          const rs=await session.revisions(null);assert.equal(rs.items.length,1);assert.equal(rs.completeness,'COMPLETE_KEY_RANGE');
          await assert.rejects(session.holes({...rs.items[0],planId:b.plan.id+999999n},null),{reason:'INCONSISTENT_FACTS'});observations.push({case:'period keyset',n,pages});
        }});
      }
    });
    await t.test('Pause keysets retain microseconds and BIGINT tie-breaks above Number.MAX_SAFE_INTEGER',async()=>{
      const b=await f.plan({distance:10}),ids=[9007199254740993n,9007199254740994n,9007199254740995n,9007199254740996n];
      for(let i=0;i<4;i++){const at='2026-01-01T00:00:00.'+(i<2?'000001':'000002')+'Z';await f.owner.$executeRaw`INSERT INTO public.maintenance_pauses(id,plan_id,paused_at,paused_by,reason,resumed_at,resumed_by)VALUES(${ids[i]},${b.plan.id},${at}::timestamptz,${f.actor.id},'Synthetic microsecond',${at}::timestamptz,${f.actor.id})`;}
      await f.assess(b,{limits:{...budget,pageSize:1},inspect:async session=>{let cursor=null;const rows=[];do{const page=await session.pauses(cursor);rows.push(...page.items);cursor=page.next;}while(cursor);assert.deepEqual(rows.map(x=>x.id),ids);assert.equal(rows[0].instant,'2026-01-01T00:00:00.000001Z');assert.equal(rows[2].instant,'2026-01-01T00:00:00.000002Z');observations.push({case:'microsecond keyset',ids:rows.map(x=>x.id),instants:rows.map(x=>x.instant)});}});
    });
    await t.test('Work-history guards distinguish none/cancelled/unassigned/assigned/in-progress/completed',async()=>{
      for(const status of [null,'CANCELLED','UNASSIGNED','ASSIGNED','IN_PROGRESS','COMPLETED']){
        const b=await f.plan({distance:-1}),p=await f.period(b,1,status==='COMPLETED'?'COMPLETED':'OPEN');if(status)await f.work(p,status);
        const answer=await f.assess(b);
        assert.equal(answer.result.kind,status==='COMPLETED'?'NO_BLOCKER_IN_COMPLETE_CONTEXT':'BLOCKER_FOUND');
        if(status!=='COMPLETED')assert.equal(answer.result.reason,status==='IN_PROGRESS'?'IN_PROGRESS':'OUTSTANDING_OBLIGATION');
        observations.push({case:'history status',status,kind:answer.result.kind,reason:answer.result.reason});
      }
      const b=await f.plan({state:'PAUSED',distance:-10}),p=await f.period(b,1),z=await f.pause(b,cal.addDays(f.today,-5)),op=await f.operation(b,z);for(let i=0;i<5;i++)await f.work(p);
      const answer=await f.assess(b,{purpose:'RESUME',op});assert.equal(answer.result.kind,'VERIFIED_RESUME_CONTEXT');assert.equal(answer.result.proof.summary.historyGuards,1);assert.ok(answer.result.proof.summary.retainedDebt>0n);
    });
    await t.test('Global IN_PROGRESS includes future due dates, while CANCELLED-only debt remains blocked',async()=>{
      const b=await f.plan({distance:10}),p=await f.period(b,1);await f.work(p,'IN_PROGRESS');const answer=await f.assess(b);assert.equal(answer.result.reason,'IN_PROGRESS');
    });
    await t.test('Revision boundaries/same-S owners/current and inherited NA membership are exact',async()=>{
      const b=await f.plan({distance:-3}),tomb=await f.period(b,2,'NOT_APPLICABLE');
      const r2=await f.owner.maintenancePlanRevision.create({data:{planId:b.plan.id,revisionNo:2,effectiveSequenceNo:2,firstOccurrenceIndex:2,anchorDate:b.revision.anchorDate,effectiveFrom:tomb.dueDate,intervalUnit:'DAY',intervalValue:1,checklist,reason:'Synthetic',createdBy:f.actor.id}});
      const r3=await f.owner.maintenancePlanRevision.create({data:{planId:b.plan.id,revisionNo:3,effectiveSequenceNo:2,firstOccurrenceIndex:2,anchorDate:b.revision.anchorDate,effectiveFrom:tomb.dueDate,intervalUnit:'DAY',intervalValue:1,checklist,reason:'Synthetic same-S',createdBy:f.actor.id}});
      await f.period(b,1,'COMPLETED');const current={...b,revision:r3};
      await f.owner.maintenancePeriod.create({data:{planId:b.plan.id,assetId:b.asset.id,revisionId:r3.id,sequenceNo:3,occurrenceIndex:2,periodCode:'BM-CURRENT-'+b.plan.id,dueDate:tomb.dueDate,status:'COMPLETED',createdAt:new Date('2000-01-01Z'),updatedAt:new Date('2000-01-01Z'),completedAt:new Date('2000-01-01Z'),checklist}});
      // Global4/local3 is due today and is still virtual: counts of two completed
      // rows cannot compensate for this exact missing identity.
      const answer=await f.assess(current,{limits:{...budget,pageSize:1}});assert.equal(answer.result.reason,'OUTSTANDING_OBLIGATION');
      ranks.push({case:'same-S inherited hole',oldRevision:b.revision.id,shadowed:r2.id,owner:r3.id,hole:tomb.id,missingGlobal:4,expectedK:3,result:answer.result.kind});
    });
    await t.test('5001 inherited tombstones stream across pages and preserve original stored mappings',async()=>{
      const b=await f.plan({distance:-1});
      await f.owner.$executeRaw`INSERT INTO public.maintenance_periods(plan_id,asset_id,revision_id,sequence_no,occurrence_index,period_code,due_date,status,checklist)
        SELECT ${b.plan.id},${b.asset.id},${b.revision.id},g,g,${'BM-HOLE-'+b.plan.id+'-'}||g,${b.anchor}::date+g,'NOT_APPLICABLE',${JSON.stringify(checklist)}::jsonb FROM generate_series(2,5002)g`;
      const next=await f.owner.maintenancePlanRevision.create({data:{planId:b.plan.id,revisionNo:2,effectiveSequenceNo:2,firstOccurrenceIndex:2,anchorDate:b.revision.anchorDate,effectiveFrom:new Date(cal.addDays(b.anchor,2)+'T00:00:00Z'),intervalUnit:'DAY',intervalValue:1,checklist,reason:'Synthetic inherited',createdBy:f.actor.id}});
      await f.period(b,1,'COMPLETED');const current={...b,revision:next};
      const answer=await f.assess(current);assert.equal(answer.result.kind,'NO_BLOCKER_IN_COMPLETE_CONTEXT');assert.equal(answer.result.certificate.coverage.periodCount,5002);
      await f.assess(current,{inspect:async session=>{let cursor=null,count=0;const rev=(await session.revisions(null)).items.find(x=>x.id===next.id);assert.ok(rev);do{const p=await session.holes(rev,cursor);count+=p.items.length;cursor=p.next;}while(cursor);assert.equal(count,5001);}});
      ranks.push({case:'large inherited prefix',inherited:5001,freeGlobal:'5003',freeK:'2',kind:answer.result.kind,metrics:answer.result.metrics});
    });
    await t.test('Checkpoint rank carry is recomputed from exact membership, not matching total counts',async()=>{
      const b=await f.plan({state:'PAUSED',distance:-10}),tomb=await f.period(b,2,'NOT_APPLICABLE');
      const next=await f.owner.maintenancePlanRevision.create({data:{planId:b.plan.id,revisionNo:2,effectiveSequenceNo:2,firstOccurrenceIndex:2,anchorDate:b.revision.anchorDate,effectiveFrom:tomb.dueDate,intervalUnit:'DAY',intervalValue:1,checklist,reason:'Synthetic',createdBy:f.actor.id}});
      const current={...b,revision:next},z=await f.pause(current,cal.addDays(f.today,-5)),op=await f.operation(current,z),row={...op.checkpoint,stage:'RANK_SCAN',position:{revisionId:next.id.toString(),sequenceNo:2,id:tomb.id.toString()},carry:{...op.checkpoint.carry,rank:'1',pending:{purpose:'OWNER_GAP',revisionId:next.id.toString(),targetSequenceNo:3,targetPeriodId:null}}};
      await f.owner.$executeRaw`UPDATE public.maintenance_resume_operations SET verification_cursor=${JSON.stringify(row)}::jsonb WHERE id=${op.id}`;
      assert.equal((await f.assess(current,{purpose:'RESUME',op})).result.kind,'VERIFIED_RESUME_CONTEXT');
      for(const wrong of [{...row,carry:{...row.carry,rank:'0'}},{...row,position:{...row.position,id:(tomb.id+100000n).toString()}},{...row,position:{...row.position,sequenceNo:1}}]){
        await f.owner.$executeRaw`UPDATE public.maintenance_resume_operations SET verification_cursor=${JSON.stringify(wrong)}::jsonb WHERE id=${op.id}`;const result=(await f.assess(current,{purpose:'RESUME',op})).result;assert.equal(result.kind,'UNKNOWN');ranks.push({case:'stale/contradictory rank',reason:result.reason});
      }
      // Keep a valid snapshot for later verification; this is owner fixture setup.
      await f.owner.$executeRaw`UPDATE public.maintenance_resume_operations SET verification_cursor=${JSON.stringify(row)}::jsonb WHERE id=${op.id}`;
    });
    await t.test('Equal NA cardinality with different membership gives different prefix rank and never hides virtual due debt',async()=>{
      for(const hole of [2,4]){const b=await f.plan({distance:-2}),na=await f.period(b,hole,'NOT_APPLICABLE');await f.period(b,1,'COMPLETED');const r=await f.owner.maintenancePlanRevision.create({data:{planId:b.plan.id,revisionNo:2,effectiveSequenceNo:2,firstOccurrenceIndex:2,anchorDate:b.revision.anchorDate,effectiveFrom:new Date(cal.addDays(b.anchor,2)+'T00:00:00Z'),intervalUnit:'DAY',intervalValue:1,checklist,reason:'Synthetic exact membership',createdBy:f.actor.id}});
        if(hole===4)await f.owner.maintenancePeriod.create({data:{planId:b.plan.id,assetId:b.asset.id,revisionId:r.id,sequenceNo:2,occurrenceIndex:2,periodCode:'BM-MEMBER-'+b.plan.id,dueDate:new Date(f.today+'T00:00:00Z'),status:'COMPLETED',createdAt:new Date('2000-01-01Z'),updatedAt:new Date('2000-01-01Z'),completedAt:new Date('2000-01-01Z'),checklist}});
        const result=(await f.assess({...b,revision:r})).result;assert.equal(result.kind,hole===2?'BLOCKER_FOUND':'NO_BLOCKER_IN_COMPLETE_CONTEXT');ranks.push({case:'same cardinality different membership',totalNa:1,holeSequence:hole,rankBeforeGlobal3:hole===2?1:0,kind:result.kind,missingIdentityIfDebt:hole===2?'global3/local2':null,actualHoleId:na.id});
      }
    });
    await t.test('Strict persisted checkpoint and native JSONB canonical byte boundary stay separate',async()=>{
      const b=await f.plan({state:'PAUSED',distance:0}),p=await f.pause(b,f.today),op=await f.operation(b,p);
      await f.assess(b,{purpose:'RESUME',op,inspect:async session=>{const before=await codec.verifyPersistedCheckpoint(session);assert.equal(before.stage,'INITIAL');
        for(const n of [16384,16385]){const value={v:'\u1eaf'.repeat(5458)+'x'.repeat(n-9-5458*3)};assert.equal(await session.measureJsonb(value),n);checkpoints.push({case:'native canonical bytes',bytes:n,typedCheckpoint:false});}
      }});
      await f.owner.$executeRaw`UPDATE public.maintenance_resume_operations SET verification_cursor='{"complete":true}' WHERE id=${op.id}`;
      assert.equal((await f.assess(b,{purpose:'RESUME',op})).result.kind,'UNKNOWN');
    });
    await t.test('Actual role ceiling, grant absence/expiry/revocation, inactive actor and no permission implication',async()=>{
      const b=await f.plan({distance:10});
      for(const role of ['NVQLTS','NQL','NPT','ADMIN']){const u=await f.user(role,['maintenance.plan.manage']);await assert.rejects(f.assess(b,{who:u}),{code:'FORBIDDEN'});}
      for(const permissions of [[],['maintenance.read']]){const u=await f.user('NVKT',permissions);await assert.rejects(f.assess(b,{who:u}),{code:'FORBIDDEN'});}
      const u=await f.user();const g=u.edges[0].grant;
      await f.owner.permissionScopeGrant.update({where:{id:g.id},data:{expiresAt:new Date('2001-01-01Z')}});await assert.rejects(f.assess(b,{who:u}),{code:'FORBIDDEN'});
      await f.owner.permissionScopeGrant.update({where:{id:g.id},data:{expiresAt:null,revokedAt:new Date('2001-01-01Z'),isActive:false}});await assert.rejects(f.assess(b,{who:u}),{code:'FORBIDDEN'});
      const inactive=await f.user();await f.owner.user.update({where:{id:inactive.id},data:{isActive:false}});await assert.rejects(f.assess(b,{who:inactive}),{code:'AUTH_REQUIRED'});
    });
    await t.test('All six actual Data Scope types and mismatch are enforced on current asset',async()=>{
      const cases=[['ALL',{}],['DEPARTMENT',{departmentId:f.dep.id}],['DEPARTMENT_TREE',{departmentId:f.dep.id}],['LOCATION',{locationId:f.location.id}],['LOCATION_TREE',{locationId:f.location.id}],['SELF',{}]];
      for(const[scope,targets]of cases){const u=await f.user('NVKT',['maintenance.plan.manage'],scope,targets),tree=scope.endsWith('_TREE'),asset=await f.asset({departmentId:tree?f.child.id:f.dep.id,locationId:tree?f.locationChild.id:f.location.id,custodianId:scope==='SELF'?u.id:null}),b=await f.plan({asset,distance:10});assert.equal((await f.assess(b,{who:u})).result.kind,'NO_BLOCKER_IN_COMPLETE_CONTEXT');
        if(scope!=='ALL'){const outside=await f.asset({departmentId:f.outside.id,locationId:null,custodianId:null}),other=await f.plan({asset:outside,distance:10});await assert.rejects(f.assess(other,{who:u}),{code:'MAINTENANCE_NOT_FOUND'});}
      }
    });
    await t.test('Deleted/retired/state-before-stale and wrong operation rowVersion fail closed',async()=>{
      const deleted=await f.plan({distance:10});await f.owner.asset.update({where:{id:deleted.asset.id},data:{deletedAt:new Date()}});await assert.rejects(f.assess(deleted),{code:'MAINTENANCE_NOT_FOUND'});
      const retired=await f.plan({distance:10});await f.owner.asset.update({where:{id:retired.asset.id},data:{lifecycleStatus:'RETIRED'}});await assert.rejects(f.assess({...retired,plan:{...retired.plan,lockVersion:2n}}),{code:'INVALID_STATE'});
      const b=await f.plan({state:'PAUSED',distance:-10}),p=await f.pause(b,cal.addDays(f.today,-2)),op=await f.operation(b,p);await f.owner.$executeRaw`UPDATE public.maintenance_resume_operations SET row_version=2 WHERE id=${op.id}`;
      assert.equal((await f.assess(b,{purpose:'RESUME',op})).result.kind,'UNKNOWN');
      assert.deepEqual((await f.assess(b)).result,{kind:'UNKNOWN',reason:'INCOMPLETE_CONTEXT'});
    });
    await t.test('Owner/global client/RR/unlocked fake handles and resource exhaustion never acquire proof',async()=>{
      const b=await f.plan({distance:10});await assert.rejects(f.assess(b,{client:f.owner}),{code:'AUTHORIZATION_NOT_CONFIGURED'});
      await assert.rejects(metadata.openMetadataSession(f.db,f.actor,f.request(b),budget),{code:'INTERNAL_SERVER_ERROR'});
      await assert.rejects(f.db.$transaction(tx=>metadata.openMetadataSession(tx,f.actor,f.request(b),budget),{isolationLevel:'RepeatableRead'}),{reason:'SNAPSHOT_DRIFT'});
      for(const limits of [{...budget,maxQueries:1},{...budget,maxPayloadBytes:1},{...budget,maxFacts:1},{...budget,maxCalendarProbes:1},{...budget,pageSize:1,maxResidentFacts:1}]){const result=(await f.assess(b,{limits})).result;assert.deepEqual(result,{kind:'UNKNOWN',reason:'SEARCH_BUDGET'});}
      assert.deepEqual(await end.assessGlobalEnd({binding:{...b.plan}}),{kind:'UNKNOWN',reason:'INCOMPLETE_CONTEXT'});
    });
    await t.test('Terminal proof cannot be replayed across transactions or supplied as JSON/prototype clone',async()=>{
      const b=await f.plan({distance:10});let saved,oldSession;
      await f.assess(b,{inspect:async session=>{const result=await end.assessGlobalEnd(session);assert.equal(result.kind,'NO_BLOCKER_IN_COMPLETE_CONTEXT');saved=result.certificate;oldSession=session;}});
      await assert.rejects(end.assertEndCertificate(oldSession,saved));
      await f.assess(b,{inspect:async session=>{await assert.rejects(end.assertEndCertificate(session,saved),{reason:'SNAPSHOT_DRIFT'});for(const fake of [{...saved},Object.create(Object.getPrototypeOf(saved)),{binding:saved.binding,coverage:saved.coverage}])await assert.rejects(end.assertEndCertificate(session,fake),{reason:'INCOMPLETE_CONTEXT'});}});
    });
    await t.test('Business-date rollover invalidates the same-TX certificate (test-only clock response simulation)',async()=>{
      const b=await f.plan({distance:10});await f.transaction(f.db,async tx=>{
        let rollover=false;const simulated=new Proxy(tx,{get(target,key){const value=Reflect.get(target,key);if(key==='$queryRaw')return async(...args)=>{const rows=await Reflect.apply(value,target,args),sql=Array.isArray(args[0])?args[0].join(''):args[0]?.strings?.join('')??'';if(rollover&&sql.includes('clock_timestamp()'))return rows.map(row=>({...row,today:cal.addDays(row.today,1)}));return rows;};return value;}});
        const session=await metadata.openMetadataSession(simulated,f.actor,f.request(b),budget);const result=await end.assessGlobalEnd(session);assert.equal(result.kind,'NO_BLOCKER_IN_COMPLETE_CONTEXT');rollover=true;await assert.rejects(end.assertEndCertificate(session,result.certificate),{reason:'SNAPSHOT_DRIFT'});concurrency.push({name:'business date rollover',simulation:'Test-only response seam after actual PostgreSQL read; no server clock/config mutation',outcome:'SNAPSHOT_DRIFT'});
      });
    });
    await t.test('Exact full metadata rows and identity sequences are unchanged for success, blocker and UNKNOWN',async()=>{
      const negative=await f.plan({distance:10}),blocked=await f.plan({distance:-10}),paused=await f.plan({state:'PAUSED',distance:0}),z=await f.pause(paused,f.today),op=await f.operation(paused,z);
      const before=await f.snapshot(f.owner,RESUME_TABLES);const kinds=[];kinds.push((await f.assess(negative)).result.kind,(await f.assess(blocked)).result.kind,(await f.assess(negative,{limits:{...budget,maxQueries:1}})).result.kind,(await f.assess(paused,{purpose:'RESUME',op})).result.kind);
      const after=await f.snapshot(f.owner,RESUME_TABLES);assert.deepEqual(after,before);save('read-only-preservation.json',{tables:RESUME_TABLES.length,kinds,before,after,allRowsAndSequencesEqual:true});
    });
    await t.test('Native large-history1000/5001/10001/20001 facts complete without cap changes or unbounded resident facts',async()=>{
      for(const facts of [1000,5001,10001,20001]){const b=await f.plan({distance:-(facts-1)});await f.populate(b,facts-1);await f.owner.$executeRawUnsafe('ANALYZE public.maintenance_periods');const result=await f.assess(b);assert.equal(result.result.kind,'NO_BLOCKER_IN_COMPLETE_CONTEXT');assert.ok(result.result.metrics.maxPageSize<=budget.pageSize);assert.ok(result.result.metrics.maxResidentFacts<=budget.maxResidentFacts);performances.push({physicalSourceFacts:facts,periods:facts-1,kind:result.result.kind,metrics:result.result.metrics,observedSqlQueries:result.observedSqlQueries,transactionMs:result.elapsedMs,lockTiming:result.lockTiming});}
      for(const [family,sample]of f.samples){const params=JSON.parse(sample.params);assert.ok(params.every(p=>typeof p!=='number'||Number.isSafeInteger(p)));const rows=await f.db.$queryRawUnsafe('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+sample.query,...params);performances.push({family,sql:sample.query,params,explain:rows,meaning:'Executor node rows/loops are database work observations, not unique physical row counts or a constant-time claim'});}
    });
    await t.test('Resume4998/5000/5001/10001 source facts use bounded pages without changing legacy cap',async()=>{
      for(const facts of [4998,5000,5001,10001]){const b=await f.plan({state:'PAUSED',distance:1});await f.populate(b,facts-2);const pause=await f.pause(b,f.today),op=await f.operation(b,pause),answer=await f.assess(b,{purpose:'RESUME',op});assert.equal(answer.result.kind,'VERIFIED_RESUME_CONTEXT');assert.equal(answer.result.proof.summary.retainedDebt,0n);assert.equal(answer.result.proof.summary.classifiedThrough,6n);performances.push({case:'Resume large metadata',physicalSourceFacts:facts,operationExtra:1,summary:answer.result.proof.summary,metrics:answer.result.metrics,transactionMs:answer.elapsedMs,lockTiming:answer.lockTiming});}
    });
    await t.test('10001 cancelled histories do not inflate a positive blocker response',async()=>{
      const b=await f.plan({distance:-1}),p=await f.period(b,1);await f.owner.$executeRaw`INSERT INTO public.maintenance_works(asset_id,period_id,source,work_code,due_date,status,checklist,cancelled_by,cancelled_at,cancel_reason,created_at,updated_at)
        SELECT ${b.asset.id},${p.id},'PERIODIC',${'BM-CANCEL-'+b.plan.id+'-'}||g,${p.dueDate},'CANCELLED',${JSON.stringify(checklist)}::jsonb,${f.actor.id},TIMESTAMPTZ '2000-01-01Z','Synthetic',TIMESTAMPTZ '2000-01-01Z',TIMESTAMPTZ '2000-01-01Z' FROM generate_series(1,10001)g`;
      const result=await f.assess(b);assert.equal(result.result.reason,'OUTSTANDING_OBLIGATION');assert.ok(result.result.metrics.rowsReturned<100);performances.push({case:'cancelled-only10001',...result});
    });
    // Exact backend overlap: holder completes its proof but keeps the same TX
    // locks. The writer can commit only after the test explicitly releases it.
    async function race(name,b,writer){let release,ready,holderPid;const hold=new Promise(r=>release=r),started=new Promise(r=>ready=r);
      const holder=f.transaction(f.db,async tx=>{const session=await metadata.openMetadataSession(tx,f.actor,f.request(b),budget);holderPid=(await tx.$queryRaw`SELECT pg_backend_pid() AS pid`)[0].pid;const result=await end.assessGlobalEnd(session);assert.equal(result.kind,'NO_BLOCKER_IN_COMPLETE_CONTEXT');ready();await hold;await end.assertEndCertificate(session,result.certificate);});
      await started;const pending=writer();let observed;try{const until=Date.now()+8000;while(Date.now()<until){const rows=await f.owner.$queryRaw`SELECT pid,wait_event_type,pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE datname=current_database() AND usename='ips_app_runtime_v1' AND wait_event_type='Lock'`;observed=rows.find(r=>r.pid!==holderPid&&r.blockers.includes(holderPid));if(observed)break;await new Promise(r=>setTimeout(r,10));}assert.ok(observed,'actual writer lock contention');}finally{release();}await holder;await pending;concurrency.push({name,holderPid,...observed});}
    await t.test('Real calendar service writer waits on asset->plan locks held by metadata proof',async()=>{
      const b=await f.plan({distance:10}),writer=f.runtime(),{MaintenancePlanService}=require('../../src/modules/maintenance/maintenance-plan.service.ts');
      await race('actual updatePlan name mutation',b,()=>new MaintenancePlanService(writer).updatePlan(f.actor,b.plan.id,{name:'Synthetic rename',reason:'Concurrency verification',expectedVersion:'1',expectedRevisionNo:1}));
    });
    await t.test('Actual generation primitive under authorized test-only caller also waits on common locks',async()=>{
      const b=await f.plan({distance:1}),writer=f.runtime(),{MaintenancePlanRepository}=require('../../src/modules/maintenance/maintenance-plan.repository.ts'),{MaintenanceAuthorization}=require('../../src/modules/maintenance/maintenance-authorization.ts'),{MaintenanceGenerationService}=require('../../src/modules/maintenance/maintenance-generation.service.ts'),{MaintenanceAuditRepository}=require('../../src/modules/maintenance/maintenance-audit.repository.ts');
      await race('generation.run under test-only authorized caller',b,()=>f.transaction(writer,async tx=>{const repo=new MaintenancePlanRepository(),auth=new MaintenanceAuthorization(undefined,repo);await auth.authorize(tx,f.actor,'maintenance.plan.manage');await repo.lockAsset(tx,b.asset.id);await repo.lockPlan(tx,b.plan.id);const rows=(await repo.loadComplete(tx,[await repo.readPlan(tx,b.plan.id)])).get(b.plan.id);await new MaintenanceGenerationService(repo,new MaintenanceAuditRepository()).run(tx,rows,true,await repo.now(tx),cal.addDays(f.today,7),{catchUp:false,maxSlots:100,initiator:f.actor});}));
    });
    await t.test('Asset scope changes during lock acquisition are rechecked without leaking the plan',async()=>{
      const who=await f.user('NVKT',['maintenance.plan.manage'],'DEPARTMENT',{departmentId:f.dep.id}),b=await f.plan({distance:10});let release,ready;const held=new Promise(r=>release=r),started=new Promise(r=>ready=r);
      const monitor=f.runtime();const mover=f.owner.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM public.assets WHERE id=${b.asset.id} FOR UPDATE`;ready();await held;await tx.asset.update({where:{id:b.asset.id},data:{departmentId:f.outside.id}});},{timeout:15000});await started;
      const pending=f.assess(b,{who,client:f.runtime()});pending.catch(()=>{});let observed;try{const until=Date.now()+8000;while(Date.now()<until){const rows=await monitor.$queryRaw`SELECT pid,wait_event_type,pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE datname=current_database() AND usename='ips_app_runtime_v1' AND wait_event_type='Lock'`;observed=rows.find(r=>r.blockers.length);if(observed)break;await new Promise(r=>setTimeout(r,10));}assert.ok(observed);}finally{release();}await mover;await assert.rejects(pending,{code:'MAINTENANCE_NOT_FOUND'});concurrency.push({name:'scope changed before lock acquisition',...observed});
    });
    const security=await readResumeSnapshot(f.owner);assert.equal(security.security.policies.length,74);assert.deepEqual(security,catalogBefore);
    save('query-contracts.json',{budgets:budget,queriesAreReadOnly:true,observations,scope:'Metadata proofs only; owner seeding and explicit concurrency writers are outside read-only snapshots',acceptance:'NATIVE_MATRIX_EXECUTED'});
    save('performance.json',{scenarios:performances,heapMeaning:'Sampled process heap includes test/runtime; no global constant-memory claim',residentMeaning:'Conservative logical bound for a maximum of four concurrent page iterators including mapping look-aheads',productionBudgetsApproved:false});
    save('inherited-rank.json',{cases:ranks});save('checkpoint-verification.json',{cases:checkpoints});save('concurrency.json',{cases:concurrency});
  }finally{await f.close();}
});
