// Cross-component scenarios only. Existing unit/native/race suites remain intact.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFileSync,realpathSync} from 'node:fs';
import {join,resolve,dirname,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
import {Prisma} from '@prisma/client';
import {httpFixture} from './api-mvp.http.fixture.mjs';
import {cal} from './bounded-metadata.fixture.mjs';
import {verifyResumeLocal} from '../../scripts/verify-maintenance-resume-local.mjs';
const require=createRequire(import.meta.url);
const {databaseUnavailableError}=require('../../src/lib/prisma-errors.ts');
const {MaintenanceSchedulerService:Scheduler}=require('../../src/modules/maintenance/maintenance-scheduler.service.ts');
const permissions=['maintenance.read','maintenance.plan.manage','maintenance.progress.read'];
const command=(version='1',revision=1)=>({reason:'Synthetic integrated command',expectedVersion:version,expectedRevisionNo:revision});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
function success(r,status=200){assert.equal(r.status,status,r.text);assert.equal(r.json.success,true);assert.equal(r.headers.get('cache-control'),'private, no-store');return r.json;}
function failure(r,status,code){assert.equal(r.status,status,r.text);assert.equal(r.json.error.code,code);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.ok(r.headers.get('vary').toLowerCase().includes('authorization'));return r.json;}

test('MVP04 integrated HTTP/Core/Lifecycle/Scheduler/queries on exact stage12',{timeout:600000},async t=>{
 const f=await httpFixture(),owner=f.owner,actor=await f.user('NVKT',permissions),scenarios=[],checks=[],verify=()=>verifyResumeLocal({env:f.env}),scheduler=new Scheduler(f.db,verify);
 const api=(path,options={})=>f.api(path,{who:actor,...options});
 const window=(from=f.today,to=cal.addDays(f.today,7))=>'from='+from+'&to='+to;
 const one=b=>({afterId:(BigInt(b.id??b.plan.id)-1n).toString(),throughId:String(b.id??b.plan.id),finished:false,hadFailure:false,hadBacklog:false,retrySweep:false,businessDate:f.today});
 async function create(anchor=cal.addDays(f.today,-1)){const asset=await f.asset(),body={assetId:String(asset.id),name:'Integrated plan',anchorDate:anchor,intervalValue:1,intervalUnit:'DAY',checklist:[{key:'inspect',label:'Inspect',required:true,measurementRequired:false}]};const p=success(await api('/plans',{method:'POST',body}),201).data;return{asset,p,body};}
 async function rows(id){id=BigInt(id);return{plan:await owner.maintenancePlan.findUniqueOrThrow({where:{id}}),periods:await owner.maintenancePeriod.findMany({where:{planId:id},orderBy:{sequenceNo:'asc'}}),works:await owner.maintenanceWork.findMany({where:{period:{planId:id}},orderBy:{id:'asc'}}),pauses:await owner.maintenancePause.findMany({where:{planId:id},orderBy:{id:'asc'}}),audit:await owner.maintenanceAuditLog.findMany({where:{planId:id},orderBy:{id:'asc'}})};}
 async function views(id,assetId,from=f.today,to=cal.addDays(f.today,7)){
  const base='planId='+id+'&'+window(from,to),plans=success(await api('/plans?assetId='+assetId)),detail=success(await api('/plans/'+id)).data,periods=success(await api('/periods?'+base+'&limit=100')),asset=success(await api('/assets?assetId='+assetId)).data[0],progress=success(await api('/progress?'+base)).data;
  const count=periods.pagination.total;assert.equal(progress.total,count);assert.equal(Object.values(progress.statusCounts).reduce((a,b)=>a+b,0),count);assert.equal(progress.planned,count-progress.notApplicable);assert.equal(detail.status,plans.data.find(p=>p.id===String(id)).status);
  if(detail.status!=='ENDED'){assert.equal(asset.planStatus,detail.status);assert.equal(asset.nextDueDate,detail.nextDueDate);assert.equal(asset.nextFutureDueDate,detail.nextFutureDueDate);}
  else{assert.equal(asset.planStatus,'NO_PLAN');assert.equal(asset.planId,null);}
  assert.equal(new Set(periods.data.map(p=>JSON.stringify(p.logicalIdentity))).size,periods.data.length);
  return{detail,periods,asset,progress};
 }
 async function run(name,fn){await t.test(name,async()=>{const start=performance.now();await fn();scenarios.push({name,pass:true,durationMs:performance.now()-start});});}
 const cancel=async(w,why)=>owner.$executeRaw`UPDATE maintenance_works SET status='CANCELLED',cancelled_by=${actor.id},cancelled_at=GREATEST(created_at,updated_at,clock_timestamp()),cancel_reason=${why},updated_at=GREATEST(created_at,updated_at,clock_timestamp()) WHERE id=${w.id}`;
 const complete=async(p,w)=>{await owner.$executeRaw`UPDATE maintenance_works SET status='COMPLETED',assigned_to=${actor.id},assigned_by=${actor.id},assigned_at=GREATEST(created_at,updated_at,clock_timestamp()),started_at=GREATEST(created_at,updated_at,clock_timestamp()),completed_at=GREATEST(created_at,updated_at,clock_timestamp()),updated_at=GREATEST(created_at,updated_at,clock_timestamp()) WHERE id=${w.id}`;await owner.$executeRaw`UPDATE maintenance_periods SET status='COMPLETED',completed_at=GREATEST(created_at,updated_at,clock_timestamp()),updated_at=GREATEST(created_at,updated_at,clock_timestamp()) WHERE id=${p.id}`;};
 try{
  await run('A: HTTP create/Q6/Q7 persisted facts agree with all six read endpoints and Scheduler rerun',async()=>{
   const {asset,p}=await create(),before=await rows(p.id);assert.equal(before.plan.lockVersion,1n);assert.equal(before.periods.length,8);assert.equal(before.works.length,8);
   const result=await views(p.id,asset.id);assert.equal(result.progress.planned,8);assert.equal(result.progress.statusCounts.DUE,1);assert.equal(result.progress.statusCounts.UPCOMING,7);assert.equal(result.asset.nextDueDate,f.today);
   for(const item of result.periods.data){assert.ok(item.id&&item.workId);const detail=success(await api('/periods/'+item.id)).data;assert.deepEqual(detail.logicalIdentity,item.logicalIdentity);assert.equal(detail.currentWork.id,item.workId);}
   const r=await scheduler.run({},one(p));assert.equal(r.worksCreated,0);assert.equal(r.status,'COMPLETE');assert.deepEqual(await rows(p.id),before);
   failure(await api('/plans',{method:'POST',body:(await create(cal.addDays(f.today,8))).body}),409,'ACTIVE_PLAN_EXISTS');
   const a=await f.asset();const invalid={assetId:String(a.id),name:'Backdated k1',anchorDate:cal.addDays(f.today,-2),intervalUnit:'DAY',intervalValue:1,checklist:[{key:'x',label:'X',required:true,measurementRequired:false}]};failure(await api('/plans',{method:'POST',body:invalid}),400,'VALIDATION_ERROR');assert.equal(await owner.maintenancePlan.count({where:{assetId:a.id}}),0);
  });
  await run('B: HTTP name/calendar/checklist adjustment preserves frozen and cancelled identities; Scheduler matches new projection',async()=>{
   const {asset,p}=await create(),seed=await rows(p.id);await complete(seed.periods[0],seed.works.find(w=>w.periodId===seed.periods[0].id));
   const tombstone=seed.periods[2],tombWork=seed.works.find(w=>w.periodId===tombstone.id);await cancel(tombWork,'Synthetic NA fixture');await owner.maintenancePeriod.update({where:{id:tombstone.id},data:{status:'NOT_APPLICABLE'}});
   const priorCancelled=await f.work(seed.periods[1],'CANCELLED'),frozen=(await rows(p.id)).periods[0],tombBefore=await owner.maintenancePeriod.findUniqueOrThrow({where:{id:tombstone.id}});
   assert.equal(success(await api('/plans/'+p.id,{method:'PATCH',body:{...command(),name:'Name only'}})).data.version,'2');
   const checklist=[{key:'inspect',label:'Revised checklist',required:true,measurementRequired:false}];
   const changed=success(await api('/plans/'+p.id,{method:'PATCH',body:{...command('2'),intervalValue:2,checklist}})).data;assert.equal(changed.version,'3');assert.equal(changed.revisionNo,2);
   failure(await api('/plans/'+p.id,{method:'PATCH',body:{...command('3'),name:'stale revision'}}),409,'REVISION_CONFLICT');
   const stable=await rows(p.id);success(await api('/plans/'+p.id,{method:'PATCH',body:{...command('3',2),name:'Name only',intervalValue:2,checklist}}));assert.deepEqual(await rows(p.id),stable);
   assert.deepEqual(stable.periods.find(x=>x.id===frozen.id),frozen);assert.deepEqual(stable.periods.find(x=>x.id===tombstone.id),tombBefore);assert.deepEqual(await owner.maintenanceWork.findUniqueOrThrow({where:{id:priorCancelled.id}}),priorCancelled);
   assert.deepEqual(stable.periods.map(x=>x.id),seed.periods.map(x=>x.id));
   const before=await views(p.id,asset.id,f.today,cal.addDays(f.today,14)),r=await scheduler.run({},one(p));assert.equal(r.worksCreated,0);assert.equal((await rows(p.id)).plan.lockVersion,3n);
   const after=await views(p.id,asset.id,f.today,cal.addDays(f.today,14));assert.deepEqual(after.periods.data,before.periods.data);assert.equal(after.progress.completed,1);assert.equal(after.progress.notApplicable,1);
   assert.equal(after.detail.revisions.pagination.total,2);assert.ok(after.periods.data.some(x=>x.id===null));
  });
  await run('C1: HTTP same-day Pause/Scheduler/Resume retains due work and never revives future NA/CANCELLED rows',async()=>{
   const {asset,p}=await create(),before=await rows(p.id),retained=before.works.find(w=>w.periodId===before.periods[0].id);
   success(await api('/plans/'+p.id+'/pause',{method:'POST',body:command()}));const paused=await rows(p.id);assert.equal(paused.plan.status,'PAUSED');assert.deepEqual(paused.works.find(w=>w.id===retained.id),retained);assert.equal(paused.works.filter(w=>w.status==='CANCELLED').length,7);
   const skipped=await scheduler.run({},one(p));assert.equal(skipped.plansSkipped,1);assert.deepEqual(await rows(p.id),paused);
   const pausedView=await views(p.id,asset.id);assert.equal(pausedView.progress.statusCounts.DUE,1);assert.equal(pausedView.progress.notApplicable,7);
   const response=success(await api('/plans/'+p.id+'/resume',{method:'POST',body:command('2')})).data;assert.equal(response.version,'3');assert.ok(!('generation'in response));const after=await rows(p.id);assert.equal(after.works.length,8);assert.equal(after.pauses.length,1);assert.ok(after.pauses[0].resumedAt);assert.equal(after.plan.generationCursorSequenceNo,before.plan.generationCursorSequenceNo);
   const v=await views(p.id,asset.id);assert.equal(v.progress.planned,1);assert.equal(v.progress.completed,0);assert.equal(v.asset.nextFutureDueDate,cal.addDays(f.today,8));failure(await api('/plans/'+p.id+'/pause',{method:'POST',body:command('2')}),409,'REVISION_CONFLICT');
  });
  await run('C2: HTTP Resume of150 retained/365-day pause agrees with historical and current windows',async()=>{
   const b=await f.plan({state:'PAUSED',distance:-515,cursor:150});await f.pause(b,cal.addDays(f.today,-365));for(let i=1;i<=150;i++)await f.period(b,i);
   const response=success(await api('/plans/'+b.plan.id+'/resume',{method:'POST',body:command()})).data;assert.equal(response.status,'ACTIVE');const saved=await rows(b.plan.id);assert.equal(saved.works.length,157);assert.equal(saved.periods.length,157);assert.equal(saved.plan.generationCursorSequenceNo,522);assert.equal(saved.plan.lockVersion,2n);
   const historical=await views(b.plan.id,b.asset.id,cal.addDays(f.today,-514),cal.addDays(f.today,-365));assert.equal(historical.periods.pagination.total,150);assert.equal(historical.progress.statusCounts.OVERDUE,150);assert.equal(historical.asset.nextDueDate,cal.addDays(f.today,-514));
   const current=await views(b.plan.id,b.asset.id);assert.equal(current.progress.planned,7);assert.equal(current.progress.statusCounts.UPCOMING,7);assert.equal(current.asset.hasOutstandingObligations,true);assert.equal(current.asset.nextFutureDueDate,cal.addDays(f.today,1));
   assert.equal((await scheduler.run({},one(b))).worksCreated,0);assert.equal((await rows(b.plan.id)).audit.filter(a=>a.action==='GENERATE_WORK').length,157);
  });
  await run('D: Scheduler batches/failures/continuation are visible through API without false completion',async()=>{
   const lower=(await owner.$queryRaw`SELECT coalesce(max(id),0)::bigint AS id FROM maintenance_plans`)[0].id,bad=await f.plan({distance:0});await f.populate(bad,5000,'COMPLETED');
   const a=await f.plan({distance:-209}),b=await f.plan({distance:-209}),paused=await f.plan({state:'PAUSED'});await f.pause(paused,f.today);
   const ended=await f.plan();await owner.maintenancePlan.update({where:{id:ended.plan.id},data:{status:'ENDED',endedAt:new Date(),endReason:'Synthetic'}});
   const retired=await f.plan();await owner.asset.update({where:{id:retired.asset.id},data:{lifecycleStatus:'RETIRED'}});const deleted=await f.plan();await owner.asset.update({where:{id:deleted.asset.id},data:{deletedAt:new Date()}});
   const initial={afterId:lower.toString(),throughId:deleted.plan.id.toString(),finished:false,hadFailure:false,hadBacklog:false,retrySweep:false,businessDate:f.today};
   const first=await scheduler.run({runSlots:100},initial);assert.equal(first.status,'PARTIAL_FAILURE');assert.equal(first.worksCreated,100);assert.equal(first.errors[0].code,'VALIDATION_ERROR');
   const second=await scheduler.run({runSlots:100},first.continuation);assert.equal(second.worksCreated,100);assert.equal(second.status,'PARTIAL_FAILURE');
   const third=await scheduler.run({},second.continuation);assert.equal(third.plansSkipped,4);assert.equal(third.status,'PARTIAL_FAILURE');
   for(const x of [a,b]){const data=await rows(x.plan.id);assert.equal(data.works.length,100);assert.equal(data.plan.lockVersion,1n);const v=await views(x.plan.id,x.asset.id,cal.addDays(f.today,-208),cal.addDays(f.today,7));assert.equal(v.periods.pagination.total,216);assert.equal(v.periods.data.filter(p=>p.id!==null).length,100);assert.equal(v.progress.completed,0);}
   const rerun=await scheduler.run({},initial);assert.equal(rerun.status,'PARTIAL_FAILURE');for(const x of [a,b])assert.equal((await rows(x.plan.id)).works.length,200);
   checks.push({schedulerFailureCarry:true,independentProgress:true,first:{status:first.status,works:first.worksCreated},second:{status:second.status,works:second.worksCreated},badPlanNotAutoEnded:(await rows(bad.plan.id)).plan.status==='ACTIVE'});
  });
  await run('E: End blockers and successful HTTP End preserve history and stop subsequent Scheduler generation',async()=>{
   const virtual=await f.plan({distance:-5});failure(await api('/plans/'+virtual.plan.id+'/end',{method:'POST',body:command()}),409,'INVALID_STATE');
   const cancelled=await f.plan({distance:-1}),c=await f.period(cancelled,1);await f.work(c,'CANCELLED');failure(await api('/plans/'+cancelled.plan.id+'/end',{method:'POST',body:command()}),409,'INVALID_STATE');
   const started=await f.plan({distance:8}),sp=await f.period(started,1);await f.work(sp,'IN_PROGRESS');failure(await api('/plans/'+started.plan.id+'/end',{method:'POST',body:command()}),409,'INVALID_STATE');
   const unknown=await f.plan({distance:8}),up=await f.period(unknown,1);await owner.maintenancePeriod.update({where:{id:up.id},data:{dueDate:new Date(cal.addDays(f.today,100)+'T00:00:00Z')}});failure(await api('/plans/'+unknown.plan.id+'/end',{method:'POST',body:command()}),409,'INVALID_STATE');
   const {asset,p}=await create(),data=await rows(p.id);await complete(data.periods[0],data.works.find(w=>w.periodId===data.periods[0].id));const completed=(await rows(p.id)).periods[0];
   success(await api('/plans/'+p.id+'/end',{method:'POST',body:command()}));const after=await rows(p.id);assert.equal(after.plan.status,'ENDED');assert.equal(after.plan.lockVersion,2n);assert.deepEqual(after.periods[0],completed);assert.equal(after.periods.filter(x=>x.status==='NOT_APPLICABLE').length,7);assert.equal(after.works.filter(x=>x.status==='CANCELLED').length,7);
   assert.equal((await scheduler.run({},one(p))).plansSkipped,1);assert.deepEqual(await rows(p.id),after);failure(await api('/plans/'+p.id+'/resume',{method:'POST',body:command('2')}),409,'INVALID_STATE');
   const v=await views(p.id,asset.id);assert.equal(v.progress.completed,1);assert.equal(v.progress.notApplicable,7);assert.equal(v.asset.planStatus,'NO_PLAN');
  });
  await run('GET snapshots, pages and scope histories stay consistent across integrated mutations',async()=>{
   const {asset,p}=await create(),before=await rows(p.id);const v=await views(p.id,asset.id);const page2=success(await api('/periods?planId='+p.id+'&'+window()+'&limit=2&page=2'));assert.equal(page2.pagination.total,v.periods.pagination.total);assert.deepEqual(page2.data.map(x=>x.id),v.periods.data.slice(2,4).map(x=>x.id));
   success(await api('/plans/'+p.id+'?revisionLimit=1&pauseLimit=1&auditLimit=1'));success(await api('/periods/'+before.periods[0].id+'?workLimit=1'));assert.deepEqual(await rows(p.id),before);
   const scoped=await f.user('NVKT',permissions,'DEPARTMENT',{departmentId:f.outside.id});for(const path of ['/plans/'+p.id+'?auditLimit=1','/periods/'+before.periods[0].id+'?workLimit=1'])failure(await api(path,{who:scoped}),404,'MAINTENANCE_NOT_FOUND');
  });
  await run('Grant expiry while waiting for asset lock is rechecked before HTTP lifecycle writes',async()=>{
   const {p}=await create(cal.addDays(f.today,7)),who=await f.user('NVKT',['maintenance.plan.manage']),edge=who.edges[0];
   await owner.$executeRaw`UPDATE permission_scope_grants SET expires_at=clock_timestamp()+interval '5 seconds' WHERE id=${edge.grant.id}`;
   const before=await rows(p.id),reached=deferred(),release=deferred(),observer=f.runtime();let ownerPid;
   const holder=owner.$transaction(async tx=>{[ownerPid]=await tx.$queryRaw`SELECT pg_backend_pid()::int AS pid`;await tx.$queryRaw`SELECT id FROM assets WHERE id=${before.plan.assetId} FOR UPDATE`;reached.resolve();await release.promise;},{timeout:30000});holder.catch(()=>{});await reached.promise;
   const pending=api('/plans/'+p.id+'/pause',{method:'POST',who,body:command()});pending.catch(()=>{});
   try{let observed=false;for(let i=0;i<80;i++){const waits=await observer.$queryRaw`SELECT pid FROM pg_stat_activity WHERE ${ownerPid.pid}::int=ANY(pg_blocking_pids(pid))`;if(waits.length){observed=true;break;}await new Promise(r=>setTimeout(r,25));}assert.ok(observed,'HTTP writer reached native asset lock');
    for(let i=0;i<120;i++){const [clock]=await observer.$queryRaw`SELECT clock_timestamp() >= expires_at AS expired FROM permission_scope_grants WHERE id=${edge.grant.id}`;if(clock.expired)break;await new Promise(r=>setTimeout(r,50));}
    release.resolve();await holder;failure(await pending,403,'FORBIDDEN');assert.deepEqual(await rows(p.id),before);checks.push({grantExpiryAfterNativeWait:true,noBusinessChanges:true});
   }finally{release.resolve();await Promise.allSettled([holder,pending]);}
  });
  await run('Actual storage lock timeout is a sanitized protected500 without business writes',async()=>{
   const {p}=await create(cal.addDays(f.today,7)),before=await rows(p.id),reached=deferred(),release=deferred();
   const holder=owner.$transaction(async tx=>{await tx.$executeRaw`LOCK TABLE public.maintenance_periods IN ACCESS EXCLUSIVE MODE`;reached.resolve();await release.promise;},{timeout:25000});holder.catch(()=>{});await reached.promise;
   try{const reply=await api('/progress?planId='+p.id);failure(reply,500,'INTERNAL_SERVER_ERROR');assert.ok(!/SELECT|Prisma|postgresql|password/i.test(reply.text));checks.push({actualLockTimeout500:true});}
   finally{release.resolve();await holder;}assert.deepEqual(await rows(p.id),before);
  });
  await run('Owned database outage verifies cold SDK503 classification and restored HTTP reads',async()=>{
   const {asset,p}=await create(cal.addDays(f.today,7));await verify();const directory=realpathSync(f.h.directory);
   if(basename(directory)!=='data'||dirname(dirname(directory))!==resolve('archive')||!basename(dirname(directory)).startsWith('maintenance-step02-'))throw Error('Unowned fault target');
   const ctl=resolve('archive/qr-postgres/pgsql/bin/pg_ctl.exe'),stop=spawnSync(ctl,['-D',directory,'-m','fast','-w','stop'],{windowsHide:true,encoding:'utf8',timeout:60000});assert.equal(stop.status,0);
   try{
    // A stopped server may terminate a hot HTTP transport before a response.
    // Exercise cold SDK classification here; actual HTTP500/503 are pinned in
    // the separate native lock-timeout and provider-outage cases.
    const diagnostics=[];
    for(const [kind,client]of [['hot',f.db],['cold',f.runtime()]]){try{await client.$queryRaw`SELECT 1`;assert.fail('Stopped database unexpectedly available');}catch(error){diagnostics.push({kind,name:error.constructor.name,code:error.code??null,errorCode:error.errorCode??null,clientVersion:error.clientVersion??null,mappedStatus:databaseUnavailableError(error)?.statusCode??500});}}
    assert.equal(diagnostics.find(x=>x.kind==='cold').mappedStatus,503);
    checks.push({coldDatabaseMapped503:true,sdkDiagnostics:diagnostics,limitation:'Current mapping does not classify every hot-client connection-loss error as DATABASE_UNAVAILABLE; no shared mapper change in Maintenance scope.'});
   }
   finally{const start=spawnSync(ctl,['-D',directory,'-l',join(f.h.base,'restart.log'),'-w','start'],{windowsHide:true,encoding:'utf8',timeout:60000});assert.equal(start.status,0);}
   await verify();const v=await views(p.id,asset.id);assert.equal(v.detail.status,'ACTIVE');
  });
  await run('Authoritative identity-provider outage returns protected503 through actual HTTP resolver',async()=>{
   const healthy=await f.plan({distance:8});success(await api('/plans/'+healthy.plan.id));await f.auth.close();
   const response=await api('/plans/'+healthy.plan.id);failure(response,503,'AUTH_PROVIDER_UNAVAILABLE');assert.ok(!/Prisma|postgresql|password|SELECT/i.test(response.text));checks.push({actualIdentityProviderHttp503:true});
  });
 }finally{writeFileSync('docs/reports/evidence/MAINTENANCE-MVP-04/integration.json',JSON.stringify({scenarios,checks,server:f.server,ownerFixturesOnly:true},null,2)+'\n');await f.close();}
});
