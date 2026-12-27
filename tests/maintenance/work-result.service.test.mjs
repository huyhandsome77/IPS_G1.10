import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {serviceFixture,MaintenanceWorkService,clearFixture,checklist,code} from './work-result.service.fixture.mjs';
import {migrateWorkStage} from './work-result-foundation.fixture.mjs';
import {WORK_RESULT_NOTIFICATION_MIGRATION, WORK_RESULT_REPAIR_FINDING_MIGRATION, WORK_RESULT_TABLES, readWorkResultSnapshot} from '../../prisma/maintenance-work-result-deployment-safety.mjs';
import {readQrCatalog} from '../../prisma/qr-catalog.mjs';
const require=createRequire(import.meta.url),out=process.env.MAINTENANCE_WORK_RESULT_EVIDENCE_DIR??'docs/reports/evidence/MAINTENANCE-WORK-RESULT-STEP-03';
const results={scope:'Actual production services and RBAC on isolated native PostgreSQL; CLEAR is a test-only dependency, not FR-07 verification',checks:[]};
const save=()=>writeFileSync(join(out,'native-results.json'),JSON.stringify(results,null,2)+'\n');
const body=(w,outcome='PASSED',extra={})=>({expectedWorkVersion:w.version,performedAt:new Date().toISOString(),content:'Synthetic execution',items:[{key:'inspect',completed:true,measurement:2.5}],outcome,conditionAfter:'UNKNOWN',...(outcome==='FOLLOW_UP'?{outstanding:'Synthetic outstanding'}:{}),...extra});
const findingBody=work=>({expectedWorkVersion:work.version,performedAt:new Date().toISOString(),outcome:'REPAIR_REQUIRED',defectDescription:'Synthetic damage'});
test('Work/Result services: business rules, real grant chain, transactions and concurrent requests',{timeout:600000},async t=>{
 mkdirSync(out,{recursive:true});const f=await serviceFixture();
 const check=async(name,fn)=>t.test(name,async()=>{try{await fn();results.checks.push({name,status:'PASS'});}catch(e){results.checks.push({name,status:'FAIL',code:e.code??null,message:e.message,
  cause:e.cause?{name:e.cause.name,code:e.cause.code??null,sqlState:e.cause.meta?.code??null,message:String(e.cause.message).replace(/postgres(?:ql)?:\/\/[^\s]+/gi,'<hidden-local-url>')}:null});throw e;}finally{save();}});
 try{
  await check('Inspection validation, decimal measurements, idempotent create and hash conflict',async()=>{
   const a=await f.asset(),input={assetId:String(a.id),observedAt:new Date().toISOString(),observation:'Synthetic',measurements:[{key:'voltage',value:12.5}],finding:'MAINTENANCE_NEEDED',requestKey:'inspection-repeat'};
   const first=await f.service.createInspection(f.tech.actor,input),again=await f.service.createInspection(f.tech.actor,input);
   assert.equal(first.replayed,false);assert.equal(again.replayed,true);assert.equal(first.data.id,again.data.id);assert.equal(first.data.measurements[0].value,12.5);
   await assert.rejects(f.service.createInspection(f.tech.actor,{...input,observation:'Changed'}),code('IDEMPOTENCY_CONFLICT'));
   await assert.rejects(f.service.createInspection(f.tech.actor,{...input,requestKey:'bad',performedBy:'1'}),code('VALIDATION_ERROR'));
  });
  await check('Inspection REPAIR_NEEDED is local evidence and explicitly not a successful handoff',async()=>{
   const a=await f.asset(),v=await f.service.createInspection(f.tech.actor,{assetId:String(a.id),observedAt:new Date().toISOString(),observation:'Synthetic damage',finding:'REPAIR_NEEDED',requestKey:'repair-inspection'});
   assert.equal(v.data.repairHandoffStatus,'UNAVAILABLE');
   await assert.rejects(f.service.createConditionWork(f.tech.actor,{inspectionId:v.data.id,dueDate:'2027-01-01',checklist,reason:'Synthetic',requestKey:'repair-to-work'}),code('INVALID_STATE'));
  });
  await check('CONDITION creation cardinality and replay persist after cancellation; explicit new request creates new work',async()=>{
   const c=await f.condition(),input={inspectionId:c.inspection.id,dueDate:'2027-01-01',checklist,reason:'Synthetic',requestKey:'condition-explicit'};
   await assert.rejects(f.service.createConditionWork(f.tech.actor,input),code('ACTIVE_WORK_EXISTS'));
   const old=await f.service.cancelWork(f.manager.actor,BigInt(c.work.id),{expectedWorkVersion:c.work.version,reason:'Synthetic cancel'});assert.equal(old.status,'CANCELLED');
   const created=await f.service.createConditionWork(f.tech.actor,input),cancelled=await f.service.cancelWork(f.manager.actor,BigInt(created.data.id),{expectedWorkVersion:created.data.version,reason:'Synthetic cancel'});
   const replay=await f.service.createConditionWork(f.tech.actor,input);assert.equal(replay.data.id,cancelled.id);assert.equal(replay.data.status,'CANCELLED');assert.equal(replay.replayed,true);
   const next=await f.service.createConditionWork(f.tech.actor,{...input,requestKey:'condition-new-key'});assert.notEqual(next.data.id,cancelled.id);
  });
  await check('NVKT read visibility is assigned OR CONDITION creator; ALL never broadens it',async()=>{
   const mine=await f.condition(),theirs=await f.condition(f.other);
   assert.equal((await f.service.workDetail(f.tech.actor,BigInt(mine.work.id))).id,mine.work.id);
   await assert.rejects(f.service.workDetail(f.tech.actor,BigInt(theirs.work.id)),code('MAINTENANCE_NOT_FOUND'));
   await f.service.assignWork(f.manager.actor,BigInt(mine.work.id),{assignedTo:String(f.other.id),expectedWorkVersion:mine.work.version,reason:'Synthetic'});
   assert.equal((await f.service.workDetail(f.tech.actor,BigInt(mine.work.id))).id,mine.work.id);
   assert.equal((await f.service.workDetail(f.other.actor,BigInt(mine.work.id))).id,mine.work.id);
   const list=await f.service.listWorks(f.tech.actor,{assetId:String(theirs.asset.id)});assert.equal(list.pagination.total,0);
   assert.equal((await f.service.workDetail(f.tech.actor,BigInt(mine.work.id),{include:'asset'})).asset,null);
  });
  await check('Mixed-role scopes compose per edge; narrow manager scope does not broaden NVKT ALL',async()=>{
   const a=await f.condition(f.other,{locationId:f.locationA.id}),b=await f.condition(f.other,{locationId:f.locationB.id});
   const dual=await f.user('NVKT',['maintenance.work.read']);await f.grants(dual,'NVQLTS',['maintenance.work.read'],'LOCATION',{locationId:f.locationA.id});
   assert.equal((await f.service.workDetail(dual.actor,BigInt(a.work.id))).id,a.work.id);
   await assert.rejects(f.service.workDetail(dual.actor,BigInt(b.work.id)),code('MAINTENANCE_NOT_FOUND'));
  });
  await check('NPT SELF follows current asset custodian; ADMIN has no business bypass',async()=>{
   const npt=await f.user('NPT',['maintenance.work.read'],'SELF'),admin=await f.user('ADMIN',[]),a=await f.condition(f.tech,{custodianId:npt.id}),b=await f.condition();
   assert.equal((await f.service.workDetail(npt.actor,BigInt(a.work.id))).id,a.work.id);
   await assert.rejects(f.service.workDetail(npt.actor,BigInt(b.work.id)),code('MAINTENANCE_NOT_FOUND'));
   await assert.rejects(f.service.listWorks(admin.actor),code('FORBIDDEN'));
  });
  await check('Assignee requires active mapped NVKT grant chain/scope; manager cannot self-execute or grant rights',async()=>{
   const c=await f.condition(),inactive=await f.user(),outside=await f.user('NVKT',['maintenance.work.execute'],'LOCATION',{locationId:f.locationB.id});
   await f.owner.user.update({where:{id:inactive.id},data:{isActive:false}});
   for(const u of [inactive,outside,f.manager])await assert.rejects(f.service.assignWork(f.manager.actor,BigInt(c.work.id),{assignedTo:String(u.id),expectedWorkVersion:c.work.version,reason:'Synthetic'}),code('ASSIGNEE_INELIGIBLE'));
   await assert.rejects(f.service.assignWork(f.tech.actor,BigInt(c.work.id),{assignedTo:String(f.tech.id),expectedWorkVersion:c.work.version,reason:'Synthetic'}),code('FORBIDDEN'));
  });
  await check('Out-of-scope mutations, retired create/execute and soft-deleted reads are rejected',async()=>{
   const c=await f.condition(),scoped=await f.user('NVQLTS',f.managerKeys,'LOCATION',{locationId:f.locationB.id});
   await assert.rejects(f.service.assignWork(scoped.actor,BigInt(c.work.id),{assignedTo:String(f.tech.id),expectedWorkVersion:c.work.version,reason:'Synthetic'}),code('MAINTENANCE_NOT_FOUND'));
   await f.owner.asset.update({where:{id:c.asset.id},data:{lifecycleStatus:'RETIRED'}});
   await assert.rejects(f.service.createInspection(f.tech.actor,{assetId:String(c.asset.id),observedAt:new Date().toISOString(),observation:'Synthetic',finding:'NO_ACTION',requestKey:'retired'}),code('INVALID_STATE'));
   await f.owner.asset.update({where:{id:c.asset.id},data:{deletedAt:new Date()}});
   await assert.rejects(f.service.workDetail(f.tech.actor,BigInt(c.work.id)),code('MAINTENANCE_NOT_FOUND'));
   const assigned=await f.assigned();await f.owner.asset.update({where:{id:assigned.asset.id},data:{lifecycleStatus:'RETIRED'}});
   await assert.rejects(f.service.startWork(f.tech.actor,BigInt(assigned.work.id),{expectedWorkVersion:assigned.work.version}),code('INVALID_STATE'));
  });
  await check('Verified subject/internal mapping is rechecked inside transaction',async()=>{
   const user=await f.user(),a=await f.asset();
   await f.owner.user.update({where:{id:user.id},data:{authUserId:null}});
   await assert.rejects(f.service.createInspection(user.actor,{assetId:String(a.id),observedAt:new Date().toISOString(),observation:'Synthetic',finding:'NO_ACTION',requestKey:'mapping-change'}),code('AUTH_REQUIRED'));
  });
  await check('Two concurrent assignments: one change, one version conflict, one assignment audit',async()=>{
   const c=await f.condition(),input={assignedTo:String(f.tech.id),expectedWorkVersion:c.work.version,reason:'Synthetic'};
   const r=await Promise.allSettled([f.service.assignWork(f.manager.actor,BigInt(c.work.id),input),f.service.assignWork(f.manager.actor,BigInt(c.work.id),{...input,assignedTo:String(f.other.id)})]);
   assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal(r.find(x=>x.status==='rejected').reason.code,'WORK_VERSION_CONFLICT');
   assert.equal(await f.owner.maintenanceAuditLog.count({where:{entityType:'WORK',entityId:BigInt(c.work.id),action:'ASSIGN_WORK'}}),1);
  });
  await check('Cancel/start race cannot both commit; started work cannot be reassigned or cancelled',async()=>{
   const c=await f.assigned(),input={expectedWorkVersion:c.work.version},r=await Promise.allSettled([f.service.startWork(f.tech.actor,BigInt(c.work.id),input),f.service.cancelWork(f.manager.actor,BigInt(c.work.id),{...input,reason:'Synthetic'})]);
   assert.equal(r.filter(x=>x.status==='fulfilled').length,1);
   const started=await f.started();
   await assert.rejects(f.service.cancelWork(f.manager.actor,BigInt(started.work.id),{expectedWorkVersion:started.work.version,reason:'Synthetic'}),code('INVALID_STATE'));
   await assert.rejects(f.service.assignWork(f.manager.actor,BigInt(started.work.id),{assignedTo:String(f.other.id),expectedWorkVersion:started.work.version,reason:'Synthetic'}),code('INVALID_STATE'));
  });
  await check('Production default UNKNOWN and authoritative OPEN both block execution; handoff stays unavailable',async()=>{
   const c=await f.assigned();await assert.rejects(f.unavailable.startWork(f.tech.actor,BigInt(c.work.id),{expectedWorkVersion:c.work.version}),code('REPAIR_STATUS_UNAVAILABLE'));
   const open=new MaintenanceWorkService(f.db,{async inspect(){return{status:'OPEN',requiresRecheck:true};}});
   await assert.rejects(open.startWork(f.tech.actor,BigInt(c.work.id),{expectedWorkVersion:c.work.version}),code('REPAIR_OPEN'));
   const s=await f.started();await assert.rejects(f.unavailable.recordResult(f.tech.actor,BigInt(s.work.id),'unknown-passed',body(s.work)),code('REPAIR_STATUS_UNAVAILABLE'));
   await assert.rejects(f.unavailable.recordResult(f.tech.actor,BigInt(s.work.id),'no-source-migration',findingBody(s.work)),code('AUTHORIZATION_NOT_CONFIGURED'));
   assert.equal(await f.owner.maintenanceResult.count({where:{workId:BigInt(s.work.id)}}),0);
  });
  await check('A free-text note cannot satisfy required Repair recheck; an unblocked continuation preserves startedAt',async()=>{
   const c=await f.started(),repair=new MaintenanceWorkService(f.db,{async inspect(){return{status:'CLEAR',requiresRecheck:true};}});
   await assert.rejects(repair.recordResult(f.tech.actor,BigInt(c.work.id),'recheck-missing',body(c.work)),code('REPAIR_RECHECK_REQUIRED'));
   await assert.rejects(repair.recordResult(f.tech.actor,BigInt(c.work.id),'recheck-free-text',body(c.work,'PASSED',{recheckEvidence:'Free text'})),code('REPAIR_RECHECK_REQUIRED'));
   await assert.rejects(repair.continueWork(f.tech.actor,BigInt(c.work.id),{expectedWorkVersion:c.work.version,recheckEvidence:'Free text'}),code('REPAIR_RECHECK_REQUIRED'));
   const current=await f.service.continueWork(f.tech.actor,BigInt(c.work.id),{expectedWorkVersion:c.work.version,recheckEvidence:'Optional audit note'});
   assert.equal(current.startedAt,c.work.startedAt);assert.notEqual(current.version,c.work.version);
   await assert.rejects(f.service.continueWork(f.other.actor,BigInt(c.work.id),{expectedWorkVersion:current.version,recheckEvidence:'Synthetic'}),code('FORBIDDEN'));
   await assert.rejects(f.service.continueWork(f.other.actor,BigInt(c.work.id),{expectedWorkVersion:'1',recheckEvidence:'Synthetic'}),code('FORBIDDEN'));
  });
  await check('Checklist required/measurement/unknown keys fail validation and roll back',async()=>{
   const c=await f.started();
   for(const [index,items] of [[{key:'inspect',completed:true}],[{key:'inspect',completed:false,measurement:1}],[{key:'foreign',completed:true,measurement:1}]].entries())
    await assert.rejects(f.service.recordResult(f.tech.actor,BigInt(c.work.id),'invalid-checklist-'+index,body(c.work,'PASSED',{items})),code('VALIDATION_ERROR'));
   for(const [index,performedAt]of ['2000-01-01T00:00:00Z','2999-01-01T00:00:00Z'].entries())
    await assert.rejects(f.service.recordResult(f.tech.actor,BigInt(c.work.id),'invalid-time-'+index,body(c.work,'PASSED',{performedAt})),code('VALIDATION_ERROR'));
   assert.equal(await f.owner.maintenanceResult.count({where:{workId:BigInt(c.work.id)}}),0);
  });
  await check('FOLLOW_UP, multiple PARTIAL resolutions, all open sources and immutable history',async()=>{
   const c=await f.started(),id=BigInt(c.work.id),first=await f.service.recordResult(f.tech.actor,id,'followup-a',body(c.work,'FOLLOW_UP'));
   const partial=await f.service.recordResult(f.tech.actor,id,'followup-b',body(first.data.work,'FOLLOW_UP',{resolutions:[{sourceResultId:first.data.id,disposition:'PARTIAL',evidence:'Synthetic first attempt',remaining:'Still open'}]}));
   const partial2=await f.service.recordResult(f.tech.actor,id,'followup-c',body(partial.data.work,'FOLLOW_UP',{resolutions:[{sourceResultId:first.data.id,disposition:'PARTIAL',evidence:'Synthetic second attempt',remaining:'Still open'}]}));
   await assert.rejects(f.service.recordResult(f.tech.actor,id,'too-early',body(partial2.data.work)),code('UNRESOLVED_RESULTS'));
   const done=await f.service.recordResult(f.tech.actor,id,'resolved-all',body(partial2.data.work,'PASSED',{resolutions:[first,partial,partial2].map(r=>({sourceResultId:r.data.id,disposition:'RESOLVED',evidence:'Synthetic all findings checked'}))}));
   assert.equal(done.data.work.status,'COMPLETED');assert.equal(done.data.period,null);
   const history=await f.service.listResults(f.tech.actor,{workId:c.work.id});assert.equal(history.pagination.total,4);assert.equal(history.data.find(r=>r.id===first.data.id).outstanding,'Synthetic outstanding');
   assert.equal(await f.owner.maintenanceResultResolution.count({where:{sourceResultId:BigInt(first.data.id)}}),3);
  });
  await check('Concurrent same-key completion replays exactly once; different payload and new completion key conflict',async()=>{
   const c=await f.started(),input=body(c.work),id=BigInt(c.work.id),r=await Promise.all([f.service.recordResult(f.tech.actor,id,'complete-same',input),f.service.recordResult(f.tech.actor,id,'complete-same',input)]);
   assert.equal(r.filter(v=>v.replayed).length,1);assert.equal(r[0].data.id,r[1].data.id);assert.equal(await f.owner.maintenanceResult.count({where:{workId:id}}),1);
   await assert.rejects(f.service.recordResult(f.tech.actor,id,'complete-same',{...input,content:'Changed'}),code('IDEMPOTENCY_CONFLICT'));
   await assert.rejects(f.service.recordResult(f.tech.actor,id,'complete-other',body(r[0].data.work)),code('INVALID_STATE'));
   const another=await f.started(),anotherId=BigInt(another.work.id),anotherInput=body(another.work);
   const distinct=await Promise.allSettled(['race-a','race-b'].map(key=>f.service.recordResult(f.tech.actor,anotherId,key,anotherInput)));
   assert.equal(distinct.filter(v=>v.status==='fulfilled').length,1);
   assert.equal(distinct.find(v=>v.status==='rejected').reason.code,'WORK_VERSION_CONFLICT');
   assert.equal(await f.owner.maintenanceResult.count({where:{workId:anotherId}}),1);
  });
  await check('Condition update requires its own grant; PASSED does not imply GOOD or change lifecycle/location/custodian',async()=>{
   const limited=await f.user('NVKT',f.technicianKeys.filter(k=>k!=='maintenance.condition.update')),restricted=await f.started(limited);
   await assert.rejects(f.service.recordResult(limited.actor,BigInt(restricted.work.id),'condition-denied',body(restricted.work,'PASSED',{conditionAfter:'GOOD',updateAssetCondition:true,conditionEvidence:'Synthetic'})),code('FORBIDDEN'));
   assert.equal(await f.owner.maintenanceResult.count({where:{workId:BigInt(restricted.work.id)}}),0);
   const c=await f.started(),before=await f.owner.asset.findUniqueOrThrow({where:{id:c.asset.id}});
   await f.service.recordResult(f.tech.actor,BigInt(c.work.id),'no-auto-good',body(c.work,'PASSED',{conditionAfter:'GOOD'}));
   assert.equal((await f.owner.asset.findUniqueOrThrow({where:{id:c.asset.id}})).conditionStatus,before.conditionStatus);
   const d=await f.started(),old=await f.owner.asset.findUniqueOrThrow({where:{id:d.asset.id}});
   await f.service.recordResult(f.tech.actor,BigInt(d.work.id),'explicit-condition',body(d.work,'PASSED',{conditionAfter:'GOOD',updateAssetCondition:true,conditionEvidence:'Synthetic observed good'}));
   const after=await f.owner.asset.findUniqueOrThrow({where:{id:d.asset.id}});assert.equal(after.conditionStatus,'GOOD');
   for(const k of ['lifecycleStatus','locationId','departmentId','custodianId'])assert.equal(after[k],old[k]);
   assert.equal(await f.owner.assetHistory.count({where:{assetId:d.asset.id,eventType:'MAINTENANCE',fieldName:'condition_status'}}),1);
  });
  await check('Grant revocation blocks replay; stale grants and identity cannot be used as a capability',async()=>{
   const u=await f.user(),c=await f.started(u),input=body(c.work),id=BigInt(c.work.id);
   await f.service.recordResult(u.actor,id,'revoked-replay',input);
   await f.owner.$executeRaw`UPDATE public.permission_scope_grants g SET is_active=false,revoked_at=GREATEST(g.created_at,statement_timestamp())
    FROM public.role_permissions rp,public.permissions p,public.user_roles ur WHERE g.role_permission_id=rp.id AND rp.permission_id=p.id AND g.user_role_id=ur.id AND ur.user_id=${u.id} AND p.permission_code='maintenance.result.create'`;
   await assert.rejects(f.service.recordResult(u.actor,id,'revoked-replay',input),code('FORBIDDEN'));assert.equal(await f.owner.maintenanceResult.count({where:{workId:id}}),1);
  });
  await check('New Results require execute and result grants; replay retains committed-result authorization',async()=>{
   const revoke=async(u,p)=>f.owner.$executeRaw`UPDATE public.permission_scope_grants g SET is_active=false,revoked_at=GREATEST(g.created_at,statement_timestamp())
    FROM public.role_permissions rp,public.permissions p,public.user_roles ur WHERE g.role_permission_id=rp.id AND rp.permission_id=p.id AND g.user_role_id=ur.id AND ur.user_id=${u.id} AND p.permission_code=${p}`;
   const u=await f.user(),c=await f.started(u),id=BigInt(c.work.id),input=body(c.work,'FOLLOW_UP');
   const first=await f.service.recordResult(u.actor,id,'execute-replay',input);await revoke(u,'maintenance.work.execute');
   assert.equal((await f.service.recordResult(u.actor,id,'execute-replay',input)).data.id,first.data.id);
   await assert.rejects(f.service.recordResult(u.actor,id,'execute-revoked',body(first.data.work)),code('FORBIDDEN'));
   assert.equal(await f.owner.maintenanceResult.count({where:{workId:id}}),1);
   const v=await f.user(),d=await f.started(v);await revoke(v,'maintenance.result.create');
   await assert.rejects(f.service.recordResult(v.actor,BigInt(d.work.id),'result-revoked',body(d.work)),code('FORBIDDEN'));
   for(const mode of ['expiry','scope']){
    const target=await f.user(),s=await f.started(target);
    if(mode==='expiry')await f.owner.$executeRaw`UPDATE public.permission_scope_grants g SET expires_at=statement_timestamp()-interval '1 second'
     FROM public.role_permissions rp,public.permissions p,public.user_roles ur WHERE g.role_permission_id=rp.id AND rp.permission_id=p.id AND g.user_role_id=ur.id AND ur.user_id=${target.id} AND p.permission_code='maintenance.work.execute'`;
    else await f.owner.$executeRaw`UPDATE public.permission_scope_grants g SET scope_type='LOCATION',location_id=${f.locationB.id}
     FROM public.role_permissions rp,public.permissions p,public.user_roles ur WHERE g.role_permission_id=rp.id AND rp.permission_id=p.id AND g.user_role_id=ur.id AND ur.user_id=${target.id} AND p.permission_code='maintenance.work.execute'`;
    await assert.rejects(f.service.recordResult(target.actor,BigInt(s.work.id),'execute-'+mode,body(s.work)),code(mode==='scope'?'MAINTENANCE_NOT_FOUND':'FORBIDDEN'));
    assert.equal(await f.owner.maintenanceResult.count({where:{workId:BigInt(s.work.id)}}),0);
   }
  });
  await check('Zero-row Asset update rolls back Result, Resolution, Work, Period, history and audit on native transaction',async()=>{
   const c=await f.periodic(),assigned=await f.service.assignWork(f.manager.actor,c.work.id,{assignedTo:String(f.tech.id),expectedWorkVersion:String(c.work.lockVersion),reason:'Synthetic'});
   const started=await f.service.startWork(f.tech.actor,c.work.id,{expectedWorkVersion:assigned.version});
   const first=await f.service.recordResult(f.tech.actor,c.work.id,'zero-before',body(started,'FOLLOW_UP'));
   const before=await f.owner.asset.findUniqueOrThrow({where:{id:c.asset.id}}),auditBefore=await f.owner.maintenanceAuditLog.count({where:{assetId:c.asset.id}});
   let intercepted=0;
   const db={$transaction:(run,options)=>f.db.$transaction(tx=>run(new Proxy(tx,{get(target,key){
    if(key==='$executeRaw')return(strings,...values)=>{if(strings.join('').includes('UPDATE public.assets SET condition_status=')){intercepted++;return Promise.resolve(0);}return target.$executeRaw(strings,...values);};
    const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;
   }})),options)};
   const broken=new MaintenanceWorkService(db,clearFixture);
   await assert.rejects(broken.recordResult(f.tech.actor,c.work.id,'zero-update',body(first.data.work,'PASSED',{updateAssetCondition:true,conditionAfter:'GOOD',conditionEvidence:'Synthetic',resolutions:[{sourceResultId:first.data.id,disposition:'RESOLVED',evidence:'Synthetic'}]})),code('ASSET_CONDITION_CONFLICT'));
   assert.equal(intercepted,1);assert.equal(await f.owner.maintenanceResult.count({where:{workId:c.work.id}}),1);
   assert.equal(await f.owner.maintenanceResultResolution.count({where:{workId:c.work.id}}),0);
   const after=await f.owner.maintenanceWork.findUniqueOrThrow({where:{id:c.work.id}});assert.equal(after.status,'IN_PROGRESS');assert.equal(String(after.lockVersion),first.data.work.version);
   assert.equal((await f.owner.maintenancePeriod.findUniqueOrThrow({where:{id:c.work.periodId}})).status,'OPEN');
   assert.equal((await f.owner.asset.findUniqueOrThrow({where:{id:c.asset.id}})).conditionStatus,before.conditionStatus);
   assert.equal(await f.owner.assetHistory.count({where:{assetId:c.asset.id,eventType:'MAINTENANCE'}}),0);
   assert.equal(await f.owner.maintenanceAuditLog.count({where:{assetId:c.asset.id}}),auditBefore);
  });
  await check('PERIODIC PAUSED retains due Work/assignment and blocks manual execution/assignment/replacement',async()=>{
   const c=await f.periodic(),assigned=await f.service.assignWork(f.manager.actor,c.work.id,{assignedTo:String(f.tech.id),expectedWorkVersion:String(c.work.lockVersion),reason:'Synthetic'});
   await f.lifecycle.pausePlan(f.tech.actor,BigInt(c.plan.id),{expectedVersion:c.plan.version,expectedRevisionNo:c.plan.revisionNo,reason:'Synthetic pause'});
   const retained=await f.owner.maintenanceWork.findUniqueOrThrow({where:{id:c.work.id}});assert.equal(retained.status,'ASSIGNED');assert.equal(retained.assignedTo,f.tech.id);
   await assert.rejects(f.service.assignWork(f.manager.actor,c.work.id,{assignedTo:String(f.other.id),expectedWorkVersion:assigned.version,reason:'Synthetic'}),code('INVALID_STATE'));
   await assert.rejects(f.service.startWork(f.tech.actor,c.work.id,{expectedWorkVersion:assigned.version}),code('INVALID_STATE'));
   await assert.rejects(f.service.cancelWork(f.manager.actor,c.work.id,{expectedWorkVersion:assigned.version,reason:'Synthetic'}),code('INVALID_STATE'));
   const replacement=await f.periodic(),cancelled=await f.service.cancelWork(f.manager.actor,replacement.work.id,{expectedWorkVersion:String(replacement.work.lockVersion),reason:'Synthetic'});
   await f.lifecycle.pausePlan(f.tech.actor,BigInt(replacement.plan.id),{expectedVersion:replacement.plan.version,expectedRevisionNo:replacement.plan.revisionNo,reason:'Synthetic'});
   await assert.rejects(f.service.replacementWork(f.manager.actor,replacement.work.periodId,{cancelledWorkId:cancelled.id,expectedWorkVersion:cancelled.version,reason:'Synthetic',requestKey:'paused-replacement'}),code('INVALID_STATE'));
  });
  await check('PERIODIC explicit replacement preserves cancelled snapshot and replays; completion updates the same Period',async()=>{
   const c=await f.periodic(),cancelled=await f.service.cancelWork(f.manager.actor,c.work.id,{expectedWorkVersion:String(c.work.lockVersion),reason:'Synthetic cancel'});
   const input={cancelledWorkId:cancelled.id,expectedWorkVersion:cancelled.version,reason:'Synthetic replacement',requestKey:'period-replacement'};
   const replacement=await f.service.replacementWork(f.manager.actor,c.work.periodId,input),again=await f.service.replacementWork(f.manager.actor,c.work.periodId,input);
   assert.equal(again.replayed,true);assert.equal(replacement.data.id,again.data.id);assert.equal(replacement.data.dueDate,cancelled.dueDate);assert.deepEqual(replacement.data.checklist,cancelled.checklist);
   const assigned=await f.service.assignWork(f.manager.actor,BigInt(replacement.data.id),{assignedTo:String(f.tech.id),expectedWorkVersion:replacement.data.version,reason:'Synthetic'});
   const started=await f.service.startWork(f.tech.actor,BigInt(assigned.id),{expectedWorkVersion:assigned.version});
   const done=await f.service.recordResult(f.tech.actor,BigInt(started.id),'period-complete',body(started));assert.equal(done.data.period.id,String(c.work.periodId));assert.equal(done.data.period.status,'COMPLETED');
   const old=await f.owner.maintenanceWork.findUniqueOrThrow({where:{id:c.work.id}});assert.equal(old.status,'CANCELLED');assert.equal(old.lockVersion,BigInt(cancelled.version));
  });
  await check('Late audit failure rolls back Result, Resolution, Work, Period and condition/history',async()=>{
   const c=await f.periodic(),assigned=await f.service.assignWork(f.manager.actor,c.work.id,{assignedTo:String(f.tech.id),expectedWorkVersion:String(c.work.lockVersion),reason:'Synthetic'}),started=await f.service.startWork(f.tech.actor,c.work.id,{expectedWorkVersion:assigned.version});
   const {MaintenanceAuditRepository}=require('../../src/modules/maintenance/maintenance-audit.repository.ts'),audit=new MaintenanceAuditRepository();
   const broken=new MaintenanceWorkService(f.db,clearFixture,undefined,undefined,{append:async(tx,v)=>{if(v.action==='RECORD_RESULT')throw Error('Synthetic storage failure');return audit.append(tx,v);}});
   const first=await f.service.recordResult(f.tech.actor,c.work.id,'before-late-fail',body(started,'FOLLOW_UP'));
   const before=await f.owner.asset.findUniqueOrThrow({where:{id:c.asset.id}});
   await assert.rejects(broken.recordResult(f.tech.actor,c.work.id,'late-fail',body(first.data.work,'PASSED',{updateAssetCondition:true,conditionAfter:'GOOD',conditionEvidence:'Synthetic',resolutions:[{sourceResultId:first.data.id,disposition:'RESOLVED',evidence:'Synthetic recheck'}]})),code('INTERNAL_SERVER_ERROR'));
   assert.equal(await f.owner.maintenanceResult.count({where:{workId:c.work.id}}),1);assert.equal(await f.owner.maintenanceResultResolution.count({where:{workId:c.work.id}}),0);assert.equal((await f.owner.maintenanceWork.findUniqueOrThrow({where:{id:c.work.id}})).status,'IN_PROGRESS');
   assert.equal((await f.owner.maintenancePeriod.findUniqueOrThrow({where:{id:c.work.periodId}})).status,'OPEN');assert.equal((await f.owner.asset.findUniqueOrThrow({where:{id:c.asset.id}})).conditionStatus,before.conditionStatus);
   assert.equal(await f.owner.assetHistory.count({where:{assetId:c.asset.id,eventType:'MAINTENANCE'}}),0);
  });
  await check('Result detail and history keep scoped parents, filter before pagination and protect asset profile fields', async () => {
    const work = await f.started();
    const workId = BigInt(work.work.id);
    const payload = body(work.work, 'FOLLOW_UP');
    const first = await f.service.recordResult(f.tech.actor, workId, 'history-one', payload);
    const second = await f.service.recordResult(f.tech.actor, workId, 'history-two', { ...payload, expectedWorkVersion: first.data.work.version });
    const detail = await f.service.resultDetail(f.tech.actor, BigInt(second.data.id));
    assert.equal(detail.performedByName, f.tech.fullName);
    assert.equal(detail.workCode, work.work.workCode);
    assert.equal(detail.periodCode, null);
    assert.equal(detail.periodId, null);
    assert.equal(detail.assetId, String(work.asset.id));
    assert.equal(detail.source, 'CONDITION');
    assert.equal('requestHash' in detail, false);
    const recent = await f.service.listResultHistory(f.tech.actor, { workId }, { limit: '1', outcome: 'FOLLOW_UP' });
    assert.equal(recent.pagination.total, 2);
    assert.equal(recent.data[0].id, second.data.id);
    const older = await f.service.listResultHistory(f.tech.actor, { assetId: work.asset.id }, { page: '2', limit: '1' });
    assert.equal(older.data[0].id, first.data.id);
    const byCode = await f.service.listResultHistory(f.tech.actor, { workId }, { q: work.work.workCode });
    assert.equal(byCode.pagination.total, 2);
    assert.equal((await f.service.listResultHistory(f.tech.actor, { workId }, { q: work.asset.assetCode })).pagination.total, 0);
    const manager = await f.user('NVQLTS', ['maintenance.work.read', 'asset.read'], 'LOCATION', { locationId: f.locationA.id });
    const byAsset = await f.service.listResultHistory(manager.actor, { assetId: work.asset.id }, {
      q: work.asset.assetCode, locationId: String(f.locationA.id), source: 'CONDITION',
    });
    assert.equal(byAsset.pagination.total, 2);
    assert.equal((await f.service.listWorks(manager.actor, { q: work.asset.assetCode })).pagination.total, 1);
    const outside = await f.user('NVQLTS', ['maintenance.work.read'], 'LOCATION', { locationId: f.locationB.id });
    await assert.rejects(f.service.resultDetail(outside.actor, BigInt(second.data.id)), code('MAINTENANCE_NOT_FOUND'));
    await assert.rejects(f.service.listResultHistory(outside.actor, { assetId: work.asset.id }, {}), code('MAINTENANCE_NOT_FOUND'));
    await assert.rejects(f.service.listResultHistory(f.other.actor, { workId }, {}), code('MAINTENANCE_NOT_FOUND'));
    await assert.rejects(f.service.listResultHistory(f.tech.actor, { workId }, { outcome: 'UNKNOWN' }), code('VALIDATION_ERROR'));
    const empty = await f.asset();
    assert.equal((await f.service.listResultHistory(manager.actor, { assetId: empty.id }, {})).pagination.total, 0);
  });
  const { MaintenanceWorkNotifications } = require('../../src/modules/maintenance/maintenance-work-notifications.ts');
  const { NotificationService } = require('../../src/modules/notifications/notification.service.ts');
  const { NotificationRepository } = require('../../src/modules/notifications/notification.repository.ts');
  const enabled = new MaintenanceWorkService(f.db, clearFixture, undefined, undefined, undefined, new MaintenanceWorkNotifications(true));
  await check('Enabling emission on stage 13 rolls back assignment and audit when vocabulary is missing', async () => {
    const c = await f.condition();
    const workId = BigInt(c.work.id);
    const before = await f.owner.maintenanceAuditLog.count({ where: { assetId: c.asset.id } });
    await assert.rejects(enabled.assignWork(f.manager.actor, workId, {
      assignedTo: String(f.tech.id), expectedWorkVersion: c.work.version, reason: 'Synthetic pre-migration',
    }), error => error.cause?.meta?.code === '23514');
    const unchanged = await f.owner.maintenanceWork.findUniqueOrThrow({ where: { id: workId } });
    assert.equal(unchanged.status, 'UNASSIGNED');
    assert.equal(String(unchanged.lockVersion), c.work.version);
    assert.equal(await f.owner.maintenanceAuditLog.count({ where: { assetId: c.asset.id } }), before);
  });
  await check('Stage 14 fresh and upgrade preserve the stage 13 catalog, security and existing rows', async () => {
    const catalog = async db => {
      const { constraints, ...rest } = await readQrCatalog(db, WORK_RESULT_TABLES);
      return { ...rest, constraints: constraints.filter(row => row.conname !== 'notifications_event_reference_check') };
    };
    const migrationHistory = () => f.owner.$queryRaw`SELECT migration_name, checksum, finished_at, rolled_back_at
      FROM public._prisma_migrations ORDER BY migration_name`;
    const before = await catalog(f.upgrade.db);
    const beforeHistory = await migrationHistory();
    const security = (await readWorkResultSnapshot(f.upgrade.db)).security;
    const prior = await f.owner.notification.create({ data: {
      recipientId: f.manager.id, eventType: 'TRANSFER_RECEIVED', eventKey: 'local-historical-notification',
      title: 'Synthetic', message: 'Synthetic', referenceType: 'TRANSFER', referenceId: 1n,
    } });
    results.notificationMigrations = [f.migrate(14), migrateWorkStage(f.fresh, 14)];
    const history = await migrationHistory();
    assert.equal(history.length, 14);
    assert.deepEqual(history.slice(0, 13), beforeHistory);
    assert.equal(history[13].migration_name, WORK_RESULT_NOTIFICATION_MIGRATION);
    assert.ok(history[13].finished_at);
    assert.deepEqual(await catalog(f.upgrade.db), before);
    assert.deepEqual((await readWorkResultSnapshot(f.upgrade.db)).security, security);
    assert.deepEqual(await f.owner.notification.findUniqueOrThrow({ where: { id: prior.id } }), prior);
    const eventConstraint = async db => (await readQrCatalog(db, ['notifications'])).constraints
      .find(row => row.conname === 'notifications_event_reference_check');
    assert.deepEqual(await eventConstraint(f.fresh.db), await eventConstraint(f.upgrade.db));
    await assert.rejects(f.db.$executeRaw`INSERT INTO public.notifications(recipient_id,event_type,event_key,title,message,reference_type,reference_id)
      VALUES(${f.tech.id},'MAINTENANCE_WORK_ASSIGNED','local-invalid-reference','Synthetic','Synthetic','MAINTENANCE_RESULT',1)`,
      error => error.meta?.code === '23514');
  });
  await check('Assignment and reassignment create scoped inbox rows exactly once per audit occurrence', async () => {
    const c = await f.condition();
    const workId = BigInt(c.work.id);
    const changeTo = (assignedTo, version) => enabled.assignWork(f.manager.actor, workId, {
      assignedTo: String(assignedTo), expectedWorkVersion: version, reason: 'Synthetic notification',
    });
    const assigned = await changeTo(f.tech.id, c.work.version);
    const same = await changeTo(f.tech.id, assigned.version);
    assert.equal(same.version, assigned.version);
    const changed = await changeTo(f.other.id, assigned.version);
    await assert.rejects(changeTo(f.other.id, assigned.version), code('WORK_VERSION_CONFLICT'));
    await changeTo(f.tech.id, changed.version);
    const relevant = await f.owner.notification.findMany({ where: { referenceType: 'MAINTENANCE_WORK', referenceId: workId } });
    assert.equal(relevant.filter(row => row.eventType === 'MAINTENANCE_WORK_ASSIGNED').length, 1);
    const reassignment = relevant.filter(row => row.eventType === 'MAINTENANCE_WORK_REASSIGNED');
    assert.equal(reassignment.length, 3);
    const audit = await f.owner.maintenanceAuditLog.findMany({ where: { entityId: workId, entityType: 'WORK',
      action: { in: ['ASSIGN_WORK', 'REASSIGN_WORK'] } } });
    assert.equal(audit.length, 3);
    assert.equal(new Set(relevant.map(row => row.eventKey)).size, 3);
    for (const row of relevant) assert.ok(audit.some(item => row.eventKey.endsWith(':' + item.id + ':V1')));
    const inbox = await new NotificationService(f.db).list(f.other.id);
    assert.equal(inbox.data.filter(item => item.referenceType === 'MAINTENANCE_WORK' && item.referenceId === c.work.id).length, 1);
  });
  await check('FOLLOW_UP and PASSED notify only scoped managers and the current custodian, with no replay writes', async () => {
    const custodian = await f.user('NPT', ['maintenance.work.read'], 'SELF');
    const outside = await f.user('NVQLTS', ['maintenance.work.read'], 'LOCATION', { locationId: f.locationB.id });
    const c = await f.condition(f.tech, { custodianId: custodian.id });
    const workId = BigInt(c.work.id);
    const assigned = await f.service.assignWork(f.manager.actor, workId, {
      assignedTo: String(f.tech.id), expectedWorkVersion: c.work.version, reason: 'Synthetic',
    });
    const started = await f.service.startWork(f.tech.actor, workId, { expectedWorkVersion: assigned.version });
    const followInput = body(started, 'FOLLOW_UP');
    const follow = await enabled.recordResult(f.tech.actor, workId, 'notify-follow', followInput);
    assert.equal((await enabled.recordResult(f.tech.actor, workId, 'notify-follow', followInput)).replayed, true);
    const followRows = await f.owner.notification.findMany({ where: { eventType: 'MAINTENANCE_RESULT_FOLLOW_UP', referenceId: BigInt(follow.data.id) } });
    assert.ok(followRows.some(row => row.recipientId === f.manager.id));
    assert.ok(followRows.every(row => row.recipientId !== outside.id && row.recipientId !== custodian.id));
    const passInput = body(follow.data.work, 'PASSED', { resolutions: [
      { sourceResultId: follow.data.id, disposition: 'RESOLVED', evidence: 'Synthetic verification' },
    ] });
    const completion = await Promise.all([
      enabled.recordResult(f.tech.actor, workId, 'notify-pass', passInput),
      enabled.recordResult(f.tech.actor, workId, 'notify-pass', passInput),
    ]);
    assert.equal(completion.filter(row => row.replayed).length, 1);
    assert.equal(completion[0].data.id, completion[1].data.id);
    const passRows = await f.owner.notification.findMany({ where: { eventType: 'MAINTENANCE_WORK_COMPLETED', referenceId: workId } });
    assert.ok(passRows.some(row => row.recipientId === custodian.id));
    assert.ok(passRows.some(row => row.recipientId === f.manager.id));
    assert.ok(passRows.every(row => row.recipientId !== outside.id));
    assert.equal(new Set(passRows.map(row => row.recipientId)).size, passRows.length);
    assert.equal(await f.owner.maintenanceAuditLog.count({ where: { entityType: 'WORK', entityId: workId, action: 'COMPLETE_WORK' } }), 1);
  });
  await check('A PostgreSQL error after inbox insertion rolls back the result, audit and notification', async () => {
    const c = await f.started();
    const workId = BigInt(c.work.id);
    const beforeNotices = await f.owner.notification.count();
    const beforeAudit = await f.owner.maintenanceAuditLog.count({ where: { assetId: c.asset.id } });
    class FailingRepository extends NotificationRepository {
      async insertIfAbsent(tx, value) {
        const inserted = await super.insertIfAbsent(tx, value);
        await tx.$executeRaw`SELECT 1 / 0`;
        return inserted;
      }
    }
    const broken = new MaintenanceWorkService(f.db, clearFixture, undefined, undefined, undefined,
      new MaintenanceWorkNotifications(true, new FailingRepository()));
    await assert.rejects(broken.recordResult(f.tech.actor, workId, 'notice-fails', body(c.work, 'FOLLOW_UP')),
      error => error.cause?.meta?.code === '22012');
    assert.equal(await f.owner.maintenanceResult.count({ where: { workId } }), 0);
    assert.equal(await f.owner.maintenanceAuditLog.count({ where: { assetId: c.asset.id } }), beforeAudit);
    assert.equal(await f.owner.notification.count(), beforeNotices);
    assert.equal(String((await f.owner.maintenanceWork.findUniqueOrThrow({ where: { id: workId } })).lockVersion), c.work.version);
  });
  await check('Stage 15 extends only the result and inbox checks and preserves existing data and security', async () => {
    const catalog = db => readQrCatalog(db, WORK_RESULT_TABLES);
    const before = await catalog(f.upgrade.db);
    const security = (await readWorkResultSnapshot(f.upgrade.db)).security;
    const seed = await f.owner.maintenanceResult.findFirstOrThrow({ orderBy: { id: 'asc' } });
    results.repairFindingMigrations = [f.migrate(15), migrateWorkStage(f.fresh, 15)];
    const history = await f.owner.$queryRaw`SELECT migration_name FROM public._prisma_migrations ORDER BY migration_name`;
    assert.equal(history.length, 15);
    assert.equal(history[14].migration_name, WORK_RESULT_REPAIR_FINDING_MIGRATION);
    const after = await catalog(f.upgrade.db);
    const excluded = ['maintenance_result_items_check', 'maintenance_repair_finding_items_check', 'notifications_event_reference_check'];
    const unchanged = c => ({ ...c, constraints: c.constraints.filter(row => !excluded.includes(row.conname)) });
    assert.deepEqual(unchanged(after), unchanged(before));
    assert.deepEqual((await readWorkResultSnapshot(f.upgrade.db)).security, security);
    assert.deepEqual(await f.owner.maintenanceResult.findUniqueOrThrow({ where: { id: seed.id } }), seed);
    assert.deepEqual((await catalog(f.fresh.db)).constraints.filter(row => excluded.includes(row.conname)),
      after.constraints.filter(row => excluded.includes(row.conname)));
  });
  await check('A finding is saved under the default UNKNOWN and an isolated OPEN guard, even without checklist items', async () => {
    const unknown = new MaintenanceWorkService(f.db, undefined, undefined, undefined, undefined, new MaintenanceWorkNotifications(true));
    const open = new MaintenanceWorkService(f.db, { async inspect() { return { status: 'OPEN', requiresRecheck: true }; } });
    const pending = await f.assigned();
    await assert.rejects(unknown.recordResult(f.tech.actor, BigInt(pending.work.id), 'finding-before-start', findingBody(pending.work)), code('INVALID_STATE'));
    const limited = await f.user();
    const limitedWork = await f.started(limited);
    await f.owner.$executeRaw`UPDATE public.permission_scope_grants g SET is_active=false,revoked_at=GREATEST(g.created_at,statement_timestamp())
      FROM public.role_permissions rp,public.permissions p,public.user_roles ur
      WHERE g.role_permission_id=rp.id AND rp.permission_id=p.id AND g.user_role_id=ur.id
        AND ur.user_id=${limited.id} AND p.permission_code='maintenance.work.execute'`;
    await assert.rejects(unknown.recordResult(limited.actor, BigInt(limitedWork.work.id), 'finding-no-execute', findingBody(limitedWork.work)), code('FORBIDDEN'));
    const c = await f.periodic();
    const assigned = await f.service.assignWork(f.manager.actor, c.work.id, {
      assignedTo: String(f.tech.id), expectedWorkVersion: String(c.work.lockVersion), reason: 'Synthetic',
    });
    const started = await f.service.startWork(f.tech.actor, c.work.id, { expectedWorkVersion: assigned.version });
    const input = findingBody(started);
    const scopeOut = await f.user('NVKT', f.technicianKeys, 'LOCATION', { locationId: f.locationB.id });
    await assert.rejects(unknown.recordResult(scopeOut.actor, c.work.id, 'finding-outside', input), code('MAINTENANCE_NOT_FOUND'));
    await assert.rejects(unknown.recordResult(f.other.actor, c.work.id, 'finding-wrong-assignee', input), code('FORBIDDEN'));
    await assert.rejects(unknown.recordResult(f.tech.actor, c.work.id, 'finding-future', {
      ...input, performedAt: '2999-01-01T00:00:00Z',
    }), code('VALIDATION_ERROR'));

    const race = await Promise.allSettled(['finding-new-a', 'finding-new-b'].map(key =>
      unknown.recordResult(f.tech.actor, c.work.id, key, input)));
    const index = race.findIndex(entry => entry.status === 'fulfilled');
    assert.notEqual(index, -1);
    assert.equal(race[1-index].reason.code, 'WORK_VERSION_CONFLICT');
    const result = race[index].value.data;
    const key = index === 0 ? 'finding-new-a' : 'finding-new-b';
    assert.equal(result.repairHandoffStatus, 'UNAVAILABLE');
    assert.deepEqual(result.items, []);
    assert.equal(result.conditionAfter, 'UNKNOWN');
    assert.equal(result.work.status, 'IN_PROGRESS');
    assert.equal(result.period.status, 'OPEN');
    assert.equal((await f.owner.asset.findUniqueOrThrow({ where: { id: c.asset.id } })).conditionStatus, c.asset.conditionStatus);
    const replay = await unknown.recordResult(f.tech.actor, c.work.id, key, input);
    assert.equal(replay.replayed, true);
    assert.equal(replay.data.id, result.id);
    await assert.rejects(unknown.recordResult(f.tech.actor, c.work.id, key, { ...input, defectDescription: 'Different' }), code('IDEMPOTENCY_CONFLICT'));
    const audits = await f.owner.maintenanceAuditLog.findMany({ where: { entityType: 'RESULT', entityId: BigInt(result.id) } });
    assert.equal(audits.length, 1);
    assert.equal(audits[0].afterData.technicalStop, true);
    assert.equal(audits[0].actorId, f.tech.id);
    const notices = await f.owner.notification.findMany({ where: { eventType: 'MAINTENANCE_RESULT_DEFECT_FOUND', referenceId: BigInt(result.id) } });
    assert.equal(notices.filter(row => row.recipientId === f.manager.id).length, 1);
    assert.ok(notices.every(row => row.eventKey === 'MAINTENANCE_DEFECT:MAINTENANCE_RESULT:' + result.id + ':V1'));

    await assert.rejects(f.service.recordResult(f.tech.actor, c.work.id, 'blocked-even-clear', body(result.work, 'PASSED', {
      recheckEvidence: 'Unverified', resolutions: [{ sourceResultId: result.id, disposition: 'RESOLVED', evidence: 'Unverified' }],
    })), code('UNRESOLVED_REPAIR_FINDING'));
    await assert.rejects(f.service.continueWork(f.tech.actor, c.work.id, {
      expectedWorkVersion: result.work.version, recheckEvidence: 'Unverified',
    }), code('UNRESOLVED_REPAIR_FINDING'));
    await assert.rejects(open.continueWork(f.tech.actor, c.work.id, {
      expectedWorkVersion: result.work.version, recheckEvidence: 'Unverified',
    }), code('REPAIR_OPEN'));
    assert.ok((await unknown.workDetail(f.manager.actor, c.work.id)).blockReasons.includes('UNRESOLVED_REPAIR_FINDING'));
    const next = await open.recordResult(f.tech.actor, c.work.id, 'finding-open', findingBody(result.work));
    assert.equal(next.data.repairHandoffStatus, 'UNAVAILABLE');
    assert.equal(await f.owner.maintenanceResult.count({ where: { workId: c.work.id } }), 2);
  });
  await check('NT-BT-08 stage 1 checks recipient scope and rolls back finding, notice and version together', async () => {
    const outOfScope = await f.user('NVQLTS', ['maintenance.work.read'], 'LOCATION', { locationId: f.locationB.id });
    const damaged = await f.started();
    const workId = BigInt(damaged.work.id);
    const assetId = damaged.asset.id;
    const inspection = { assetId: String(assetId), observedAt: new Date().toISOString(), observation: 'Synthetic',
      finding: 'REPAIR_NEEDED', requestKey: 'inspection-finding' };
    const first = await enabled.createInspection(f.tech.actor, inspection);
    assert.equal((await enabled.createInspection(f.tech.actor, inspection)).data.id, first.data.id);
    const recipient = await f.owner.notification.findMany({
      where: { eventType: 'MAINTENANCE_INSPECTION_DEFECT_FOUND', referenceId: BigInt(first.data.id) },
    });
    assert.equal(recipient.filter(row => row.recipientId === f.manager.id).length, 1);
    assert.ok(recipient.every(row => row.recipientId !== outOfScope.id));

    const beforeAudit = await f.owner.maintenanceAuditLog.count({ where: { assetId } });
    const beforeNotices = await f.owner.notification.count();
    class FailingFindingNotification extends NotificationRepository {
      async insertIfAbsent(tx, value) {
        await super.insertIfAbsent(tx, value);
        return tx.$executeRaw`SELECT 1 / 0`;
      }
    }
    const unavailable = new MaintenanceWorkService(f.db, undefined, undefined, undefined, undefined,
      new MaintenanceWorkNotifications(true, new FailingFindingNotification()));
    const payload = findingBody(damaged.work);
    await assert.rejects(unavailable.recordResult(f.tech.actor, workId, 'failure-retry', payload), error => error.cause?.meta?.code === '22012');
    assert.equal(await f.owner.maintenanceResult.count({ where: { workId } }), 0);
    assert.equal(await f.owner.maintenanceAuditLog.count({ where: { assetId } }), beforeAudit);
    assert.equal(await f.owner.notification.count(), beforeNotices);
    assert.equal(String((await f.owner.maintenanceWork.findUniqueOrThrow({ where: { id: workId } })).lockVersion), damaged.work.version);
    const retry = await enabled.recordResult(f.tech.actor, workId, 'failure-retry', payload);
    const resultNotices = await f.owner.notification.findMany({ where: {
      eventType: 'MAINTENANCE_RESULT_DEFECT_FOUND', referenceId: BigInt(retry.data.id),
    } });
    assert.equal(resultNotices.filter(row => row.recipientId === f.manager.id).length, 1);
    assert.ok(resultNotices.every(row => row.recipientId !== outOfScope.id));
  });
 }finally{results.cleanup=await f.close();save();}
});
