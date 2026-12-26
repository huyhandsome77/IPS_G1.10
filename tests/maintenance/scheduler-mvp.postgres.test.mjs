import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFileSync,readFileSync,existsSync,mkdirSync,rmSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {Prisma} from '@prisma/client';
import {fixture,cal} from './bounded-metadata.fixture.mjs';
import {verifyResumeLocal} from '../../scripts/verify-maintenance-resume-local.mjs';
const require=createRequire(import.meta.url);
const {MaintenanceSchedulerService:Service}=require('../../src/modules/maintenance/maintenance-scheduler.service.ts');
const {MaintenancePlanRepository:Repository}=require('../../src/modules/maintenance/maintenance-plan.repository.ts');
const {MaintenanceAuditRepository:Audit}=require('../../src/modules/maintenance/maintenance-audit.repository.ts');
const {MaintenanceLifecycleService:Lifecycle}=require('../../src/modules/maintenance/maintenance-lifecycle.service.ts');
const {MaintenanceLifecycleRepository:LifecycleRepository}=require('../../src/modules/maintenance/maintenance-lifecycle.repository.ts');
const {MaintenancePlanService:Plans}=require('../../src/modules/maintenance/maintenance-plan.service.ts');
const code=c=>e=>e.code===c;
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
async function blocked(db,pid){const end=Date.now()+8000;while(Date.now()<end){const [r]=await db.$queryRaw`SELECT pg_blocking_pids(${pid}::int) AS blockers`;if(r.blockers.length)return r.blockers;await new Promise(r=>setTimeout(r,10));}throw Error('Native lock contention was not observed');}
const command={reason:'Synthetic scheduler contention',expectedVersion:'1',expectedRevisionNo:1};

test('Scheduler exact stage12 system runtime matrix',{timeout:480000},async t=>{
 const f=await fixture(),owner=f.owner,metrics=[],races=[],verify=()=>verifyResumeLocal({env:f.env}),service=new Service(f.db,verify);
 const marker=async()=>(await owner.$queryRaw`SELECT coalesce(max(id),0)::bigint AS id FROM maintenance_plans`)[0].id;
 const scope=async(after)=>({afterId:after.toString(),throughId:(await marker()).toString(),finished:false,hadFailure:false,hadBacklog:false,businessDate:f.today});
 const one=b=>({afterId:(b.plan.id-1n).toString(),throughId:b.plan.id.toString(),finished:false,hadFailure:false,hadBacklog:false,businessDate:f.today});
 async function snapshot(b){const id=b.plan.id;return{plan:await owner.maintenancePlan.findUnique({where:{id}}),periods:await owner.maintenancePeriod.findMany({where:{planId:id},orderBy:{id:'asc'}}),works:await owner.maintenanceWork.findMany({where:{period:{planId:id}},orderBy:{id:'asc'}}),audit:await owner.maintenanceAuditLog.findMany({where:{planId:id},orderBy:{id:'asc'}})};}
 async function measured(name,action){const q=f.counters.sql,start=performance.now(),result=await action();metrics.push({name,wallMs:performance.now()-start,runtimeSql:f.counters.sql-q,result});return result;}
 const run=(name,fn)=>t.test(name,fn);
 const make=(db=f.db,repo=new Repository(),audit=new Audit())=>new Service(db,verify,repo,audit);
 try{
  await run('Full default page is exceeded: 51 plans generate D+7 work, rerun creates zero duplicates',async()=>{
   const after=await marker();for(let i=0;i<51;i++)await f.plan({distance:6});const s=await scope(after);
   const r=await measured('51 plans / page50',()=>service.run({},s));assert.equal(r.status,'COMPLETE');assert.equal(r.plansScanned,51);assert.equal(r.periodsCreated,51);assert.equal(r.worksCreated,51);
   const repeat=await measured('51 plans rerun',()=>service.run({},s));assert.equal(repeat.worksCreated,0);assert.equal(repeat.periodsCreated,0);assert.equal(repeat.status,'COMPLETE');
  });
  await run('Inclusive D,D+1,D+7, exclusive D+8; unchanged business version/revision and NULL system actor',async()=>{
   const b=await f.plan({distance:-1}),r=await service.run({},one(b));assert.equal(r.worksCreated,8);
   const ps=await owner.maintenancePeriod.findMany({where:{planId:b.plan.id},orderBy:{dueDate:'asc'}});assert.deepEqual(ps.map(p=>p.dueDate.toISOString().slice(0,10)),Array.from({length:8},(_,i)=>cal.addDays(f.today,i)));
   const saved=await owner.maintenancePlan.findUniqueOrThrow({where:{id:b.plan.id}});assert.equal(saved.lockVersion,1n);assert.equal(await owner.maintenancePlanRevision.count({where:{planId:b.plan.id}}),1);
   const audit=await owner.maintenanceAuditLog.findMany({where:{planId:b.plan.id}});assert.ok(audit.every(a=>a.actorId===null&&['MATERIALIZE_PERIOD','GENERATE_WORK','ADVANCE_CURSOR'].includes(a.action)));
  });
  await run('Overdue catch-up progresses beyond one100-slot batch with committed cursor',async()=>{
   const b=await f.plan({distance:-150}),r=await measured('Overdue batch1',()=>service.run({runSlots:100},one(b)));
   assert.equal(r.status,'HAS_BACKLOG');assert.equal(r.worksCreated,100);assert.equal((await snapshot(b)).plan.generationCursorSequenceNo,100);
   const second=await measured('Overdue batch2',()=>service.run({},r.continuation));assert.equal(second.status,'COMPLETE');assert.equal((await snapshot(b)).works.length,157);assert.equal((await snapshot(b)).plan.lockVersion,1n);
  });
  await run('Existing missing work, CANCELLED-only history and NA are classified without replacement',async()=>{
   const b=await f.plan({distance:-3}),p=await f.period(b,1),cancelled=await f.period(b,2),tombstone=await f.period(b,3,'NOT_APPLICABLE');await f.work(cancelled,'CANCELLED');await f.work(cancelled,'CANCELLED');
   const r=await service.run({},one(b));assert.equal(r.status,'COMPLETE');assert.equal(await owner.maintenanceWork.count({where:{periodId:p.id}}),1);assert.equal(await owner.maintenanceWork.count({where:{periodId:cancelled.id}}),2);assert.equal(await owner.maintenanceWork.count({where:{periodId:tombstone.id}}),0);
   assert.equal((await snapshot(b)).periods.find(x=>x.id===cancelled.id).status,'OPEN');
  });
  await run('PAUSED/ENDED/deleted/RETIRED/live Resume candidates skip without generation',async()=>{
   const after=await marker(),paused=await f.plan({state:'PAUSED',distance:0});await f.pause(paused,f.today);
   const ended=await f.plan({distance:0});await owner.maintenancePlan.update({where:{id:ended.plan.id},data:{status:'ENDED',endedAt:new Date(),endReason:'Synthetic'}});
   const deleted=await f.plan({distance:0});await owner.asset.update({where:{id:deleted.asset.id},data:{deletedAt:new Date()}});
   const retired=await f.plan({distance:0});await owner.asset.update({where:{id:retired.asset.id},data:{lifecycleStatus:'RETIRED'}});
   const live=await f.plan({state:'PAUSED',distance:0}),pause=await f.pause(live,f.today);await f.operation(live,pause);await owner.maintenancePlan.update({where:{id:live.plan.id},data:{status:'ACTIVE'}});
   const r=await service.run({},await scope(after));assert.equal(r.plansSkipped,5);assert.equal(r.worksCreated,0);assert.equal(r.plansProcessed,0);
   // Resolve the intentionally inconsistent synthetic live fixture for later sweeps.
   await owner.maintenancePlan.update({where:{id:live.plan.id},data:{status:'PAUSED'}});
  });
  await run('Five backlogged plans share run budgets fairly; each receives100 slots before next sweep',async()=>{
   const after=await marker(),plans=[];for(let i=0;i<5;i++)plans.push(await f.plan({distance:-209}));let s=await scope(after);
   const outputs=[];for(let i=0;i<5;i++){const r=await service.run({pageSize:2,maxPlans:2,runSlots:100},s);s=r.continuation;outputs.push(r);assert.equal(r.status,'HAS_BACKLOG');}
   for(const b of plans)assert.equal((await snapshot(b)).plan.generationCursorSequenceNo,100);
   assert.equal(s.finished,true);let r=await service.run({},s);r=await service.run({},r.continuation);assert.equal(r.status,'COMPLETE');
   for(const b of plans)assert.equal((await snapshot(b)).works.length,216);
   metrics.push({name:'Fairness5 plans,100-slot run budget',firstSweep:outputs.map(r=>({scanned:r.plansScanned,works:r.worksCreated,after:r.continuation.afterId})),finalStatus:r.status});
  });
  for(const point of ['period','work','audit'])await run('Failure after '+point+' mutation rolls back batch and independent plan progresses',async()=>{
   const after=await marker(),bad=await f.plan({distance:0}),good=await f.plan({distance:0}),before=await snapshot(bad);
   class Fault extends Repository{async insertPeriod(...args){const r=await super.insertPeriod(...args);if(point==='period'&&r.planId===bad.plan.id)throw Error('Synthetic period fault');return r;}async insertWork(...args){const r=await super.insertWork(...args);if(point==='work'&&args[1].assetId===bad.asset.id)throw Error('Synthetic work fault');return r;}}
   class FaultAudit extends Audit{async append(tx,v){const r=await super.append(tx,v);if(point==='audit'&&v.planId===bad.plan.id)throw Error('Synthetic audit fault');return r;}}
   const r=await make(f.db,new Fault(),new FaultAudit()).run({},await scope(after));assert.equal(r.status,'PARTIAL_FAILURE');assert.equal(r.plansFailed,1);assert.equal(r.worksCreated,7);assert.equal(r.pendingRetry,true);assert.deepEqual(await snapshot(bad),before);assert.equal((await snapshot(good)).works.length,7);
   const fixed=await service.run({},r.continuation);assert.equal(fixed.status,'COMPLETE');assert.equal((await snapshot(bad)).works.length,7);
  });
  await run('Failed candidate survives cross-run discovery continuation and is retried next sweep',async()=>{
   const after=await marker(),bad=await f.plan({distance:0}),next=await f.plan({distance:0});let attempts=0;
   class Fault extends Repository{async loadComplete(tx,plans){if(plans[0].id===bad.plan.id){attempts++;throw Error('Synthetic permanent failure');}return super.loadComplete(tx,plans);}}
   const failService=make(f.db,new Fault()),r=await failService.run({maxPlans:1},await scope(after));assert.equal(r.status,'PARTIAL_FAILURE');
   const second=await failService.run({maxPlans:1},r.continuation);assert.equal(second.worksCreated,7);assert.equal(second.status,'PARTIAL_FAILURE');assert.equal(second.continuation.finished,true);assert.equal((await snapshot(next)).works.length,7);
   const third=await failService.run({},second.continuation);assert.equal(third.status,'PARTIAL_FAILURE');assert.equal(attempts,2);
   const repairing=await service.run({maxPlans:1},third.continuation);assert.equal(repairing.pendingRetry,true);assert.equal(repairing.status,'PARTIAL_FAILURE');
   assert.equal((await service.run({},repairing.continuation)).status,'COMPLETE');
  });
  await run('Crash after commit before checkpoint update replays safely from persisted DB cursor',async()=>{
   const b=await f.plan({distance:0}),s=one(b);await assert.rejects(service.run({batchSlots:3,runSlots:3},s,async()=>{throw Error('Synthetic post-commit process crash');}));
   assert.equal((await snapshot(b)).works.length,3);assert.equal((await snapshot(b)).plan.generationCursorSequenceNo,3);
   const r=await service.run({batchSlots:3,runSlots:3},s);assert.equal(r.worksCreated,3);assert.equal((await snapshot(b)).works.length,6);
   const last=await service.run({},one(b));assert.equal(last.status,'COMPLETE');assert.equal(last.worksCreated,1);assert.equal((await snapshot(b)).works.length,7);
  });
  await run('Technical retry is finite and does not retry CHECK/FK/ACL failures',async()=>{
   const b=await f.plan({distance:0});let tries=0;
   class Transient extends Repository{async loadComplete(...args){if(++tries===1)throw new Prisma.PrismaClientKnownRequestError('Synthetic rollback',{code:'P2034',clientVersion:'6.19.3'});return super.loadComplete(...args);}}
   const r=await make(f.db,new Transient()).run({},one(b));assert.equal(r.retries,1);assert.equal(r.status,'COMPLETE');
   for(const sql of ['23503','23514','42501']){let attempts=0;class Permanent extends Repository{async loadComplete(){attempts++;throw new Prisma.PrismaClientKnownRequestError('Synthetic database fault',{code:'P2010',clientVersion:'6.19.3',meta:{code:sql}});}}
    const failed=await make(f.db,new Permanent()).run({},one(b));assert.equal(attempts,1);assert.equal(failed.status,'PARTIAL_FAILURE');assert.equal(failed.errors[0].code,'DB_'+sql);}
  });
  await run('Soft duration exhaustion and midnight rollover cannot report COMPLETE or commit a stale-date batch',async()=>{
   const b=await f.plan({distance:0}),before=await snapshot(b);
   class SlowDiscovery extends Repository{async schedulerCandidates(...args){await new Promise(r=>setTimeout(r,5));return super.schedulerCandidates(...args);}}
   const timed=await make(f.db,new SlowDiscovery()).run({runMs:1},one(b));assert.equal(timed.status,'HAS_BACKLOG');assert.deepEqual(await snapshot(b),before);
   class Midnight extends Repository{calls=0;async now(...args){const n=await super.now(...args);return ++this.calls>=3?new Date(n.getTime()+86400000):n;}}
   const changed=await make(f.db,new Midnight()).run({},one(b));assert.equal(changed.status,'PARTIAL_FAILURE');assert.equal(changed.errors[0].code,'SCHEDULER_DATE_CHANGED');assert.deepEqual(await snapshot(b),before);
  });
  await run('Actual CLI writes bound local checkpoint; rerun, corrupt/mismatch and shared target fail safely',async()=>{
   const after=await marker(),b=await f.plan({distance:0}),dir=resolve('archive/maintenance-scheduler-state');mkdirSync(dir,{recursive:true});const file=join(dir,'native-cli.json');
   const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(?:PG|DATABASE_URL$|DIRECT_URL$|SUPABASE_|ASSET_QR_|MAINTENANCE_)/i.test(k))),...f.env,DATABASE_URL:'postgresql://unused@blocked.invalid/unused'};
   const cli=(args=[],e=env)=>spawnSync(process.execPath,['scripts/run-maintenance-scheduler.mjs','--state',file,...args],{env:e,encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:1024*1024});
   try{let r=cli(['--run-slots','1']);assert.equal(r.status,2,r.stderr);assert.equal(JSON.parse(r.stdout).status,'HAS_BACKLOG');for(let i=0;i<4&&r.status===2;i++)r=cli();assert.equal(r.status,0,r.stderr);const saved=readFileSync(file,'utf8');assert.ok(!saved.includes('postgresql:'));assert.equal(JSON.parse(saved).binding.stage,12);assert.equal((await snapshot(b)).works.length,7);
    r=cli();assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(r.stdout).worksCreated,0);
    writeFileSync(file,'{broken');r=cli();assert.equal(r.status,1);assert.ok(r.stderr.includes('CHECKPOINT_INVALID'));
    const wrong=JSON.parse(saved);wrong.binding.systemIdentifier='0';writeFileSync(file,JSON.stringify(wrong)+'\n');r=cli();assert.equal(r.status,1);assert.ok(r.stderr.includes('CHECKPOINT_MISMATCH'));
    r=cli([],{...env,MAINTENANCE_RESUME_REVIEW_RUNTIME_URL:'postgresql://ips_app_runtime_v1@invalid.example.invalid:54329/ips_maintenance_resume_upgrade'});assert.equal(r.status,1);assert.ok(r.stderr.includes('LOCAL_TARGET_REQUIRED'));assert.equal((await snapshot(b)).works.length,7);
    assert.ok(!existsSync(file+'.lock'));assert.equal(await marker(),b.plan.id);assert.ok(b.plan.id>after);
   }finally{if(dirname(dir)!==resolve('archive'))throw Error('Unowned CLI state cleanup');rmSync(dir,{recursive:true});}
  });
  for(const race of ['scheduler','pause','end','update'])await run('Native Scheduler contention versus '+race,async()=>{
   const b=await f.plan({distance:0}),reached=deferred(),release=deferred(),other=f.runtime(),observer=f.runtime();
   class Hold extends Repository{async advanceCursor(...args){reached.resolve();await release.promise;return super.advanceCursor(...args);}}
   const first=make(f.db,new Hold()).run({},one(b));first.catch(()=>{});await Promise.race([reached.promise,first]);
   const [pid]=await other.$queryRaw`SELECT pg_backend_pid()::int AS pid`;
   const second=race==='scheduler'?make(other).run({},one(b)):race==='update'?new Plans(other).updatePlan(f.actor,b.plan.id,{...command,name:'After generation'}):new Lifecycle(other)[race+'Plan'](f.actor,b.plan.id,command);second.catch(()=>{});
   try{await blocked(observer,pid.pid);release.resolve();const a=await first,c=await second;assert.equal(a.worksCreated,7);const rows=await snapshot(b);assert.equal(rows.works.length,7);
    if(race==='scheduler'){assert.equal(c.worksCreated,0);assert.equal(rows.plan.lockVersion,1n);}else assert.equal(rows.plan.lockVersion,2n);
    if(['pause','end'].includes(race))assert.ok(rows.works.every(w=>w.status==='CANCELLED'));
    assert.equal(rows.audit.filter(x=>x.action==='GENERATE_WORK').length,7);races.push({label:'scheduler/'+race,nativeLockWait:true});
   }finally{release.resolve();await Promise.allSettled([first,second]);}
  });
  for(const action of ['pause','end','update'])await run('Concurrent '+action+' wins; Scheduler reloads state/revision after locks',async()=>{
   const b=await f.plan({distance:0}),reached=deferred(),release=deferred(),other=f.runtime(),observer=f.runtime();
   class LifecycleHold extends LifecycleRepository{async finish(...args){reached.resolve();await release.promise;return super.finish(...args);}}
   class UpdateHold extends Repository{async applyUpdate(...args){const r=await super.applyUpdate(...args);reached.resolve();await release.promise;return r;}}
   const first=action==='update'?new Plans(f.db,new UpdateHold()).updatePlan(f.actor,b.plan.id,{...command,intervalValue:2}):new Lifecycle(f.db,new LifecycleHold())[action+'Plan'](f.actor,b.plan.id,command);first.catch(()=>{});await Promise.race([reached.promise,first]);
   const [pid]=await other.$queryRaw`SELECT pg_backend_pid()::int AS pid`,second=make(other).run({},one(b));second.catch(()=>{});
   try{await blocked(observer,pid.pid);release.resolve();await first;const r=await second,rows=await snapshot(b);assert.equal(rows.plan.lockVersion,2n);
    if(action==='update'){assert.equal(r.worksCreated,3);assert.ok(rows.periods.every(p=>p.revisionId!==b.revision.id));}else{assert.equal(r.plansSkipped,1);assert.equal(rows.works.length,0);}
    races.push({label:action+'/scheduler',nativeLockWait:true});
   }finally{release.resolve();await Promise.allSettled([first,second]);}
  });
  await run('Actual owner credential and catalog/ACL drift fail closed before business writes',async()=>{
   const b=await f.plan({distance:0}),before=await snapshot(b);
   await assert.rejects(make(owner).run({},one(b)),code('AUTHORIZATION_NOT_CONFIGURED'));assert.deepEqual(await snapshot(b),before);
   await owner.$executeRaw`GRANT SELECT ON public.maintenance_periods TO anon`;
   try{await assert.rejects(service.run({},one(b)),e=>['RESUME_SECURITY_DRIFT','CATALOG_DRIFT'].includes(e.code));assert.deepEqual(await snapshot(b),before);}
   finally{await owner.$executeRaw`REVOKE SELECT ON public.maintenance_periods FROM anon`;}
   assert.equal((await verify()).pass,true);
  });
  await run('Metadata overflow is a failed plan; healthy neighbor commits, never COMPLETE',async()=>{
   const after=await marker(),b=await f.plan({distance:0});await f.populate(b,5000,'COMPLETED');
   const good=await f.plan({distance:0}),before=await snapshot(b),r=await service.run({},await scope(after));assert.equal(r.status,'PARTIAL_FAILURE');assert.equal(r.errors[0].code,'VALIDATION_ERROR');assert.equal((await snapshot(good)).works.length,7);assert.deepEqual(await snapshot(b),before);
   const dir=resolve('archive/maintenance-scheduler-state');mkdirSync(dir,{recursive:true});const file=join(dir,'overflow-cli.json');
   try{const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(?:PG|DATABASE_URL$|DIRECT_URL$|SUPABASE_|ASSET_QR_|MAINTENANCE_)/i.test(k))),...f.env};
    const child=spawnSync(process.execPath,['scripts/run-maintenance-scheduler.mjs','--state',file],{env,encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:1024*1024});assert.equal(child.status,3,child.stderr);assert.equal(JSON.parse(child.stdout).status,'PARTIAL_FAILURE');
   }finally{if(dirname(dir)!==resolve('archive'))throw Error('Unowned CLI state cleanup');rmSync(dir,{recursive:true});}
  });
 }finally{writeFileSync('docs/reports/evidence/MAINTENANCE-MVP-02/native.json',JSON.stringify({metrics,races,syntheticFixtures:true},(_,v)=>typeof v==='bigint'?String(v):v,2)+'\n');await f.close();}
});
