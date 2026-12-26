import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
import {Prisma} from '@prisma/client';
import {fixture,cal} from './bounded-metadata.fixture.mjs';
const require=createRequire(import.meta.url);
const {MaintenanceLifecycleService:Service}=require('../../src/modules/maintenance/maintenance-lifecycle.service.ts');
const {MaintenanceLifecycleRepository:Repository}=require('../../src/modules/maintenance/maintenance-lifecycle.repository.ts');
const {MaintenanceAuditRepository:Audit}=require('../../src/modules/maintenance/maintenance-audit.repository.ts');
const {MaintenanceGenerationService:Generation}=require('../../src/modules/maintenance/maintenance-generation.service.ts');
const {SYNCHRONOUS_LIFECYCLE_LIMITS:limits}=require('../../src/modules/maintenance/maintenance-lifecycle.types.ts');
const command=(v='1',r=1)=>({reason:'Synthetic lifecycle test',expectedVersion:v,expectedRevisionNo:r});
const code=c=>e=>e.code===c;
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
async function blocked(db,pid){const end=Date.now()+8000;while(Date.now()<end){const [r]=await db.$queryRaw`SELECT pg_blocking_pids(${pid}::int) AS pids`;if(r.pids.length)return r.pids;await new Promise(r=>setTimeout(r,10));}throw Error('No native lock contention observed');}

test('Synchronous lifecycle: exact stage12, non-owner native integration',{timeout:300000},async t=>{
 const f=await fixture(),owner=f.owner,service=new Service(f.db),metrics=[],races=[];
 const tables=['maintenance_plans','maintenance_plan_revisions','maintenance_periods','maintenance_works','maintenance_pauses','maintenance_audit_logs','maintenance_resume_operations'];
 const state=async()=>{const o={};for(const table of tables)o[table]=(await owner.$queryRaw(Prisma.sql`SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb)::text AS value FROM public.${Prisma.raw(table)} t`))[0].value;return o;};
 const unchanged=async action=>{const before=await state();await action();assert.deepEqual(await state(),before);};
 const run=async(name,fn)=>t.test(name,fn);
 const invoke=(action,b,who=f.actor,input=command(),s=service)=>s[action+'Plan'](who,b.plan.id,input);
 async function measure(label,fn){const queries=f.counters.sql,start=performance.now(),value=await fn(),elapsedMs=performance.now()-start,sqlQueries=f.counters.sql-queries;const [writes]=await owner.$queryRaw`SELECT count(*)::int AS audits,coalesce(sum(octet_length(to_jsonb(a)::text)),0)::int AS audit_bytes FROM maintenance_audit_logs a WHERE plan_id=${BigInt(value.id)}`;metrics.push({label,elapsedMs,sqlQueries,persistedAudits:writes.audits,persistedAuditBytes:writes.audit_bytes,result:value});return value;}
 try{
  await run('Actual runtime has no owner/bypass/superuser or inherited owner membership',async()=>{
   const [r]=await f.db.$queryRaw`SELECT current_user AS name,r.rolsuper,r.rolbypassrls,r.rolinherit,pg_has_role(current_user,'ips_migration_owner_v1','MEMBER') AS owner_member FROM pg_roles r WHERE rolname=current_user`;
   assert.deepEqual(r,{name:'ips_app_runtime_v1',rolsuper:false,rolbypassrls:false,rolinherit:false,owner_member:false});
   assert.equal((await owner.$queryRaw`SELECT count(*)::int AS n FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`)[0].n,12);
  });
  await run('Pause preserves due=P work/assignment/history and cancels only future unstarted rows',async()=>{
   const b=await f.plan({distance:-1}),due=await f.period(b,1),pastWork=await f.work(due,'ASSIGNED'),future=await f.period(b,2),work=await f.work(future,'ASSIGNED');
   const completed=await f.period(b,3,'COMPLETED'),completedWork=await f.work(completed,'COMPLETED');
   const beforeWork=await owner.maintenanceWork.findUniqueOrThrow({where:{id:pastWork.id}});
   const p=await invoke('pause',b);assert.equal(p.status,'PAUSED');assert.equal(p.version,'2');
   assert.deepEqual(await owner.maintenanceWork.findUniqueOrThrow({where:{id:pastWork.id}}),beforeWork);
   const changed=await owner.maintenanceWork.findUniqueOrThrow({where:{id:work.id}});assert.equal(changed.status,'CANCELLED');assert.equal(changed.assignedTo,work.assignedTo);
   assert.equal((await owner.maintenancePeriod.findUniqueOrThrow({where:{id:future.id}})).status,'NOT_APPLICABLE');
   assert.equal((await owner.maintenanceWork.findUniqueOrThrow({where:{id:completedWork.id}})).status,'COMPLETED');
   assert.equal(await owner.maintenancePause.count({where:{planId:b.plan.id,resumedAt:null}}),1);
   assert.equal(await owner.maintenanceAuditLog.count({where:{planId:b.plan.id}}),4);
   await unchanged(()=>assert.rejects(invoke('pause',b),code('INVALID_STATE')));
  });
  await run('Same-day Resume never revives a future tombstone or replaces its cancelled work',async()=>{
   const b=await f.plan({distance:0}),p=await f.period(b,1),w=await f.work(p,'UNASSIGNED');
   await invoke('pause',b);const r=await invoke('resume',b,f.actor,command('2'));
   assert.equal(r.status,'ACTIVE');assert.equal(r.version,'3');assert.equal(r.generation.insertedWorks,6);
   assert.equal((await owner.maintenancePeriod.findUniqueOrThrow({where:{id:p.id}})).status,'NOT_APPLICABLE');
   assert.equal(await owner.maintenanceWork.count({where:{periodId:p.id}}),1);assert.equal((await owner.maintenanceWork.findUniqueOrThrow({where:{id:w.id}})).status,'CANCELLED');
   await unchanged(()=>assert.rejects(invoke('resume',b,f.actor,command('2')),code('INVALID_STATE')));
  });
  for(const [label,retained,days] of [['150 retained',150,0],['365 skipped days',0,365],['150 retained + 365 skipped',150,365]])await run(label+' generates fully within one atomic transaction',async()=>{
   const b=await f.plan({state:'PAUSED',distance:-(retained+days),cursor:retained}),pauseDate=cal.addDays(f.today,-days);
   await f.pause(b,pauseDate);
   for(let i=1;i<=retained;i++)await f.period(b,i);
   const r=await measure(label,()=>invoke('resume',b));
   assert.equal(r.status,'ACTIVE');assert.equal(r.version,'2');assert.equal(r.generation.insertedWorks,retained+7);
   assert.equal(r.generation.virtualSkipped,String(days));assert.equal(r.generation.insertedPeriods,7);
   assert.equal(await owner.maintenanceWork.count({where:{period:{planId:b.plan.id},status:'UNASSIGNED'}}),retained+7);
   assert.equal(await owner.maintenancePause.count({where:{planId:b.plan.id,resumedAt:null}}),0);
   const audits=await owner.maintenanceAuditLog.findMany({where:{planId:b.plan.id}});
   assert.equal(audits.filter(a=>a.action==='GENERATE_WORK').length,retained+7);
   assert.ok(audits.filter(a=>['GENERATE_WORK','MATERIALIZE_PERIOD','ADVANCE_CURSOR'].includes(a.action)).every(a=>a.actorId===null));
   assert.ok(audits.filter(a=>['CLOSE_PAUSE','RESUME_PLAN'].includes(a.action)).every(a=>a.actorId===f.actor.id));
   assert.equal(await owner.maintenanceWork.count({where:{period:{planId:b.plan.id},dueDate:{gt:new Date(pauseDate+'T00:00:00Z'),lte:new Date(f.today+'T00:00:00Z')}}}),0);
  });
  await run('Long pause arithmetic stops at stored NA exceptions and retains CANCELLED-only debt',async()=>{
   const b=await f.plan({state:'PAUSED',distance:-366}),p=await f.period(b,1),w=await f.work(p,'CANCELLED'),w2=await f.work(p,'CANCELLED');
   await f.pause(b,cal.addDays(f.today,-365));const tombstone=await f.period(b,100,'NOT_APPLICABLE');
   const r=await invoke('resume',b);assert.equal(r.generation.insertedWorks,7);assert.equal(r.generation.virtualSkipped,'364');
   assert.equal(await owner.maintenanceWork.count({where:{periodId:p.id}}),2);
   assert.equal((await owner.maintenanceWork.findUniqueOrThrow({where:{id:w.id}})).status,'CANCELLED');assert.equal((await owner.maintenanceWork.findUniqueOrThrow({where:{id:w2.id}})).status,'CANCELLED');
   assert.equal((await owner.maintenancePeriod.findUniqueOrThrow({where:{id:tombstone.id}})).status,'NOT_APPLICABLE');
   await unchanged(()=>assert.rejects(invoke('end',b,f.actor,command('2')),code('INVALID_STATE')));
  });
  await run('In-progress work at past or future dates blocks Pause and End without writes',async()=>{
   for(const distance of [-3,8]){const b=await f.plan({distance}),p=await f.period(b,1);await f.work(p,'IN_PROGRESS');
    await unchanged(()=>assert.rejects(invoke('pause',b),code('INVALID_STATE')));await unchanged(()=>assert.rejects(invoke('end',b),code('INVALID_STATE')));}
  });
  await run('End rejects missing virtual debt and OPEN CANCELLED-only debt, not just live works',async()=>{
   const virtual=await f.plan({distance:-5});await unchanged(()=>assert.rejects(invoke('end',virtual),code('INVALID_STATE')));
   const cancelled=await f.plan({distance:-1}),p=await f.period(cancelled,1);await f.work(p,'CANCELLED');await unchanged(()=>assert.rejects(invoke('end',cancelled),code('INVALID_STATE')));
  });
  await run('End ACTIVE performs measured future writes and keeps completed history',async()=>{
   const b=await f.plan({distance:8});for(let i=1;i<=120;i++){const p=await f.period(b,i);await f.work(p,i%2?'UNASSIGNED':'ASSIGNED');}
   const done=await f.period(b,121,'COMPLETED');await f.work(done,'COMPLETED');
   const r=await measure('End 120 future period/work pairs',()=>invoke('end',b));assert.equal(r.status,'ENDED');assert.equal(r.version,'2');assert.ok(r.endedAt);
   assert.equal(await owner.maintenancePeriod.count({where:{planId:b.plan.id,status:'NOT_APPLICABLE'}}),120);
   assert.equal(await owner.maintenanceWork.count({where:{period:{planId:b.plan.id},status:'CANCELLED'}}),120);
   assert.equal(await owner.maintenanceAuditLog.count({where:{planId:b.plan.id}}),241);
   assert.equal((await owner.maintenancePeriod.findUniqueOrThrow({where:{id:done.id}})).status,'COMPLETED');
   for(const action of ['end','pause','resume'])await unchanged(()=>assert.rejects(invoke(action,b),code('INVALID_STATE')));
  });
  await run('End PAUSED preserves its open pause without fabricated resumed fields',async()=>{
   const b=await f.plan({state:'PAUSED',distance:8}),p=await f.pause(b,cal.addDays(f.today,-1));
   const r=await invoke('end',b);assert.equal(r.status,'ENDED');assert.deepEqual(await owner.maintenancePause.findUniqueOrThrow({where:{id:p.id}}),p);
   assert.equal(await owner.maintenanceAuditLog.count({where:{planId:b.plan.id,action:'CLOSE_PAUSE'}}),0);
  });
  await run('Live durable operation is never bypassed by synchronous Pause/Resume/End',async()=>{
   const b=await f.plan({state:'PAUSED',distance:8}),p=await f.pause(b,f.today);await f.operation(b,p);
   for(const action of ['pause','resume','end'])await unchanged(()=>assert.rejects(invoke(action,b),code('INVALID_STATE')));
  });
  await run('Missing/expired/revoked/inactive/auth-unmapped users and ADMIN have no bypass',async()=>{
   const b=await f.plan({distance:8});
   for(const role of ['NVKT','ADMIN','NQL','NPT']){const actor=await f.user(role,[]);await unchanged(()=>assert.rejects(invoke('pause',b,actor),code('FORBIDDEN')));}
   for(const field of ['revokedAt','expiresAt','isActive']){const actor=await f.user(),edge=actor.edges[0];
    await owner.permissionScopeGrant.update({where:{id:edge.grant.id},data:{[field]:field==='isActive'?false:new Date('2001-01-01T00:00:00Z')}});
    await unchanged(()=>assert.rejects(invoke('pause',b,actor),code('FORBIDDEN')));}
   for(const extra of [{isActive:false},{authUserId:null}]){const actor=await f.user();await owner.user.update({where:{id:actor.id},data:extra});await unchanged(()=>assert.rejects(invoke('pause',b,actor),code('AUTH_REQUIRED')));}
  });
  for(const [scope,targets] of [['ALL',{}],['DEPARTMENT',{departmentId:f.dep.id}],['DEPARTMENT_TREE',{departmentId:f.dep.id}],['LOCATION',{locationId:f.location.id}],['LOCATION_TREE',{locationId:f.location.id}],['SELF',{}]])await run('Lifecycle uses actual '+scope+' data scope',async()=>{
   const actor=await f.user('NVKT',['maintenance.plan.manage'],scope,targets);
   const a=await f.asset({departmentId:scope==='DEPARTMENT_TREE'?f.child.id:f.dep.id,locationId:scope==='LOCATION_TREE'?f.locationChild.id:f.location.id,custodianId:scope==='SELF'?actor.id:null});
   const b=await f.plan({asset:a,distance:8});assert.equal((await invoke('pause',b,actor)).status,'PAUSED');
   assert.equal((await invoke('resume',b,actor,command('2'))).status,'ACTIVE');assert.equal((await invoke('end',b,actor,command('3'))).status,'ENDED');
   if(scope!=='ALL'){const outside=await f.plan({asset:await f.asset({departmentId:f.outside.id,locationId:null,custodianId:null}),distance:8});await unchanged(()=>assert.rejects(invoke('pause',outside,actor),code('MAINTENANCE_NOT_FOUND')));}
  });
  await run('Deleted/retired assets, stale version/revision and exhausted version cannot mutate',async()=>{
   for(const data of [{deletedAt:new Date()}, {lifecycleStatus:'RETIRED'}]){const b=await f.plan({distance:8});await owner.asset.update({where:{id:b.asset.id},data});await unchanged(()=>assert.rejects(invoke('pause',b),code(data.deletedAt?'MAINTENANCE_NOT_FOUND':'INVALID_STATE')));}
   const b=await f.plan({distance:8});for(const input of [command('2'),command('1',2)])await unchanged(()=>assert.rejects(invoke('pause',b,f.actor,input),code('REVISION_CONFLICT')));
   await owner.maintenancePlan.update({where:{id:b.plan.id},data:{lockVersion:9223372036854775807n}});
   await unchanged(()=>assert.rejects(invoke('pause',b,f.actor,command('9223372036854775807')),code('INVALID_STATE')));
  });
  await run('Fault after work mutation or audit insertion rolls back all tables',async()=>{
   for(const point of ['work','period','audit','final']){
    const b=await f.plan({distance:8}),p=await f.period(b,1);await f.work(p,'ASSIGNED');
    class FaultRepo extends Repository{async excludePeriod(...args){await super.excludePeriod(...args);if(point==='period')throw Error('Synthetic period fault');}async cancelWork(...args){await super.cancelWork(...args);if(point==='work')throw Error('Synthetic work fault');}async finish(...args){const r=await super.finish(...args);if(point==='final')throw Error('Synthetic final fault');return r;}}
    class FaultAudit extends Audit{async append(...args){const r=await super.append(...args);if(point==='audit')throw Error('Synthetic audit fault');return r;}}
    await unchanged(()=>assert.rejects(invoke('pause',b,f.actor,command(),new Service(f.db,new FaultRepo(),undefined,new FaultAudit())),code('INTERNAL_SERVER_ERROR')));
   }
  });
  await run('Incomplete Resume, pair-write fault and final fault restore PAUSED/open pause/cursor/history',async()=>{
   for(const point of ['budget','work','final']){
    const b=await f.plan({state:'PAUSED',distance:-150});await f.pause(b,f.today);
    class FaultRepo extends Repository{async insertWork(...args){const r=await super.insertWork(...args);if(point==='work')throw Error('Synthetic pair fault');return r;}async finish(...args){const r=await super.finish(...args);if(point==='final')throw Error('Synthetic final fault');return r;}}
    const s=new Service(f.db,new FaultRepo(),undefined,undefined,{...limits,maxPairs:point==='budget'?100:200});
    await unchanged(()=>assert.rejects(invoke('resume',b,f.actor,command(),s),code(point==='budget'?'INVALID_STATE':'INTERNAL_SERVER_ERROR')));
   }
  });
  await run('Future-effects budget and End final-write fault leave no partial cancellation',async()=>{
   const b=await f.plan({distance:8}),p=await f.period(b,1);await f.work(p,'ASSIGNED');
   const small=new Service(f.db,undefined,undefined,undefined,{...limits,maxEffects:1});
   for(const action of ['pause','end'])await unchanged(()=>assert.rejects(invoke(action,b,f.actor,command(),small),code('INVALID_STATE')));
   class Fault extends Repository{async finish(...args){await super.finish(...args);throw Error('Synthetic End failure after mutations');}}
   await unchanged(()=>assert.rejects(invoke('end',b,f.actor,command(),new Service(f.db,new Fault())),code('INTERNAL_SERVER_ERROR')));
  });
  await run('Missing open pause and inconsistent stored pause-range facts cannot be resumed',async()=>{
   const noPause=await f.plan({state:'PAUSED',distance:8});
   await unchanged(()=>assert.rejects(invoke('resume',noPause),code('INVALID_STATE')));
   const b=await f.plan({state:'PAUSED',distance:-10});await f.pause(b,cal.addDays(f.today,-10));await f.period(b,2);
   await unchanged(()=>assert.rejects(invoke('resume',b),code('INVALID_STATE')));
  });
  await run('End unknown assessment and date rollover fail closed before commit',async()=>{
   const b=await f.plan({distance:8});
   class Rollover extends Repository{calls=0;async now(...args){const n=await super.now(...args);return ++this.calls>1?new Date(n.getTime()+86400000):n;}}
   await unchanged(()=>assert.rejects(invoke('end',b,f.actor,command(),new Service(f.db,new Rollover())),code('INVALID_STATE')));
   const invalid=await f.plan({distance:8}),p=await f.period(invalid,1);
   await owner.maintenancePeriod.update({where:{id:p.id},data:{dueDate:new Date(cal.addDays(f.today,100)+'T00:00:00Z')}});
   assert.equal((await f.assess(invalid)).result.kind,'UNKNOWN');
   await unchanged(()=>assert.rejects(invoke('end',invalid),code('INVALID_STATE')));
  });
  for(const [a,bAction,stateName] of [['pause','pause','ACTIVE'],['resume','resume','PAUSED'],['end','end','ACTIVE'],['pause','end','ACTIVE'],['resume','end','PAUSED'],['end','resume','PAUSED']])await run('Native contention '+a+' versus '+bAction+' has one commit',async()=>{
   const b=await f.plan({state:stateName,distance:8});if(stateName==='PAUSED')await f.pause(b,f.today);
   const reached=deferred(),release=deferred(),other=f.runtime(),observer=f.runtime();
   class Hold extends Repository{async finish(...args){reached.resolve();await release.promise;return super.finish(...args);}}
   const [pid]=await other.$queryRaw`SELECT pg_backend_pid()::int AS pid`;
   const first=invoke(a,b,f.actor,command(),new Service(f.db,new Hold()));first.catch(()=>{});await Promise.race([reached.promise,first]);
   const second=invoke(bAction,b,f.actor,command(),new Service(other));second.catch(()=>{});
   try{const pids=await blocked(observer,pid.pid);release.resolve();await first;await assert.rejects(second,e=>['INVALID_STATE','REVISION_CONFLICT'].includes(e.code));races.push({label:a+'/'+bAction,nativeWaitObserved:true,blockerPids:pids});
    assert.equal(await owner.maintenanceAuditLog.count({where:{planId:b.plan.id,action:{in:['PAUSE_PLAN','RESUME_PLAN','END_PLAN']}}}),1);
   }finally{release.resolve();await Promise.allSettled([first,second]);}
  });
  await run('Lifecycle versus legacy generator observes locks and never generates while PAUSED',async()=>{
   const b=await f.plan({distance:0}),reached=deferred(),release=deferred(),other=f.runtime(),observer=f.runtime();
   class Hold extends Repository{async finish(...args){reached.resolve();await release.promise;return super.finish(...args);}}
   const first=invoke('pause',b,f.actor,command(),new Service(f.db,new Hold()));first.catch(()=>{});await Promise.race([reached.promise,first]);
   const [pid]=await other.$queryRaw`SELECT pg_backend_pid()::int AS pid`;
   const second=f.transaction(other,async tx=>{const repo=new Repository();await repo.lockAsset(tx,b.asset.id);await repo.lockPlan(tx,b.plan.id);const p=await repo.readPlan(tx,b.plan.id),rows=(await repo.loadComplete(tx,[p])).get(p.id);const now=await repo.now(tx);return new Generation(repo,new Audit()).run(tx,rows,true,now,cal.addDays(f.today,7),{catchUp:true,maxSlots:100,initiator:null});});second.catch(()=>{});
   try{await blocked(observer,pid.pid);release.resolve();await first;await assert.rejects(second,code('INVALID_STATE'));assert.equal(await owner.maintenanceWork.count({where:{period:{planId:b.plan.id}}}),0);races.push({label:'pause/generation',nativeWaitObserved:true});}finally{release.resolve();await Promise.allSettled([first,second]);}
  });
  await run('Generation winner commits once before Pause cancels its future work under the same lock order',async()=>{
   const b=await f.plan({distance:0}),reached=deferred(),release=deferred(),other=f.runtime(),observer=f.runtime();
   class Hold extends Repository{async advanceCursor(...args){reached.resolve();await release.promise;return super.advanceCursor(...args);}}
   const first=f.transaction(f.db,async tx=>{const repo=new Hold();await repo.lockAsset(tx,b.asset.id);await repo.lockPlan(tx,b.plan.id);const p=await repo.readPlan(tx,b.plan.id),rows=(await repo.loadComplete(tx,[p])).get(p.id),now=await repo.now(tx);return new Generation(repo,new Audit()).run(tx,rows,true,now,cal.addDays(f.today,7),{catchUp:true,maxSlots:100,initiator:null});});first.catch(()=>{});await Promise.race([reached.promise,first]);
   const [pid]=await other.$queryRaw`SELECT pg_backend_pid()::int AS pid`,second=invoke('pause',b,f.actor,command(),new Service(other));second.catch(()=>{});
   try{await blocked(observer,pid.pid);release.resolve();assert.equal((await first).insertedWorks,7);assert.equal((await second).status,'PAUSED');assert.equal(await owner.maintenanceWork.count({where:{period:{planId:b.plan.id},status:'CANCELLED'}}),7);assert.equal(await owner.maintenanceAuditLog.count({where:{planId:b.plan.id,action:'GENERATE_WORK'}}),7);races.push({label:'generation/pause',nativeWaitObserved:true});}finally{release.resolve();await Promise.allSettled([first,second]);}
  });
  await run('Scope moved while waiting for asset lock is rechecked with non-disclosing 404',async()=>{
   const actor=await f.user('NVKT',['maintenance.plan.manage'],'DEPARTMENT',{departmentId:f.dep.id}),b=await f.plan({distance:8});
   const reached=deferred(),release=deferred(),other=f.runtime(),observer=f.runtime(),[pid]=await other.$queryRaw`SELECT pg_backend_pid()::int AS pid`;
   const change=owner.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM public.assets WHERE id=${b.asset.id} FOR UPDATE`;reached.resolve();await release.promise;await tx.asset.update({where:{id:b.asset.id},data:{departmentId:f.outside.id}});},{timeout:30000});change.catch(()=>{});await reached.promise;
   const mutate=invoke('pause',b,actor,command(),new Service(other));mutate.catch(()=>{});
   try{await blocked(observer,pid.pid);release.resolve();await change;await assert.rejects(mutate,code('MAINTENANCE_NOT_FOUND'));assert.equal(await owner.maintenanceAuditLog.count({where:{planId:b.plan.id}}),0);races.push({label:'scope-change/pause',nativeWaitObserved:true});}finally{release.resolve();await Promise.allSettled([change,mutate]);}
  });
 }finally{
  writeFileSync('docs/reports/evidence/MAINTENANCE-MVP-01/native.json',JSON.stringify({metrics,races,limits,syntheticFixtures:true,realNonOwnerRuntime:true},(_,v)=>typeof v==='bigint'?String(v):v,2)+'\n');
  await f.close();
 }
});
