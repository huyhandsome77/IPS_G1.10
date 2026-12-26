import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
import {Prisma} from '@prisma/client';
import http from 'node:http';
import {httpFixture} from './api-mvp.http.fixture.mjs';
import {cal} from './bounded-metadata.fixture.mjs';
const require=createRequire(import.meta.url);
const {MaintenanceQueryService:Queries}=require('../../src/modules/maintenance/maintenance-query.service.ts');
const {MaintenanceQueryRepository:Repository}=require('../../src/modules/maintenance/maintenance-query.repository.ts');
const {MaintenanceAuthorization:Authorization}=require('../../src/modules/maintenance/maintenance-authorization.ts');
const {AppError}=require('../../src/lib/errors.ts');
const permissions=['maintenance.read','maintenance.plan.manage','maintenance.progress.read'];
function headers(r){assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(r.headers.get('pragma'),'no-cache');assert.ok(r.headers.get('vary').toLowerCase().includes('authorization'));if(r.status===401)assert.equal(r.headers.get('www-authenticate'),'Bearer');}
function ok(r,status=200){assert.equal(r.status,status,r.text);headers(r);assert.equal(r.json.success,true);return r.json;}
function bad(r,status,code){assert.equal(r.status,status,r.text);headers(r);assert.equal(r.json.success,false);assert.equal(r.json.error.code,code);return r.json;}
const command=(v='1')=>({reason:'Synthetic HTTP lifecycle',expectedVersion:v,expectedRevisionNo:1});

test('Maintenance native and real HTTP: actual stage12 non-owner services, Next routes and production Bearer resolver',{timeout:600000},async t=>{
 const f=await httpFixture(),owner=f.owner,actor=await f.user('NVKT',permissions),evidence={server:f.server,cases:[],syntheticFixtures:true};
 const api=(path,options={})=>f.api(path,{who:actor,...options});
 const create=(assetId,extra={})=>({assetId:String(assetId),name:'HTTP plan',anchorDate:cal.addDays(f.today,7),intervalUnit:'DAY',intervalValue:1,checklist:[{key:'inspect',label:'Inspect',required:true,measurementRequired:false}],...extra});
 const window=(from=f.today,to=cal.addDays(f.today,7))=>'from='+from+'&to='+to;
 const run=async(name,fn)=>t.test(name,async()=>{const start=performance.now();await fn();evidence.cases.push({name,pass:true,durationMs:performance.now()-start});});
 async function snapshot(){const data={};for(const table of ['maintenance_plans','maintenance_plan_revisions','maintenance_periods','maintenance_works','maintenance_pauses','maintenance_audit_logs','maintenance_resume_operations'])data[table]=(await owner.$queryRaw(Prisma.sql`SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb)::text AS value FROM public.${Prisma.raw(table)} t`))[0].value;return data;}
 try{
  await run('Production resolver rejects absent/invalid/expired Bearer and inactive/unmapped users',async()=>{
   bad(await api('/plans',{token:null}),401,'AUTH_REQUIRED');bad(await api('/plans',{token:'invalid.jwt.signature'}),401,'AUTH_INVALID_TOKEN');
   bad(await api('/plans',{token:f.auth.token(actor.user,{exp:1})}),401,'AUTH_INVALID_TOKEN');
   for(const data of [{isActive:false},{authUserId:null}]){const u=await f.user('NVKT',permissions);await owner.user.update({where:{id:u.id},data});bad(await api('/plans',{who:u}),401,'AUTH_REQUIRED');}
  });
  await run('Actual non-owner runtime/profile and all eleven HTTP operations integrate existing Core/Lifecycle',async()=>{
   const [identity]=await f.db.$queryRaw`SELECT current_user AS name,r.rolsuper,r.rolbypassrls FROM pg_roles r WHERE rolname=current_user`;assert.deepEqual(identity,{name:'ips_app_runtime_v1',rolsuper:false,rolbypassrls:false});
   const asset=await f.asset(),input=create(asset.id),created=ok(await api('/plans',{method:'POST',body:input}),201).data,id=created.id;
   bad(await api('/plans',{method:'POST',body:input}),409,'ACTIVE_PLAN_EXISTS');
   assert.equal(ok(await api('/plans?assetId='+asset.id)).pagination.total,1);
   const detail=ok(await api('/plans/'+id+'?revisionLimit=1&auditLimit=1')).data;assert.equal(detail.revisions.pagination.total,1);assert.equal(detail.audit.data.length,1);
   assert.equal(ok(await api('/plans/'+id,{method:'PATCH',body:{...command(),name:'Renamed'}})).data.version,'2');
   bad(await api('/plans/'+id,{method:'PATCH',body:{...command(),name:'Stale'}}),409,'REVISION_CONFLICT');
   assert.equal(ok(await api('/plans/'+id,{method:'PATCH',body:{...command('2'),name:'Renamed'}})).data.version,'2');
   assert.equal(ok(await api('/plans/'+id+'/pause',{method:'POST',body:command('2')})).data.status,'PAUSED');
   bad(await api('/plans/'+id+'/pause',{method:'POST',body:command('2')}),409,'INVALID_STATE');
   const resumed=ok(await api('/plans/'+id+'/resume',{method:'POST',body:command('3')})).data;assert.equal(resumed.status,'ACTIVE');assert.ok(!('generation'in resumed));
   const ended=ok(await api('/plans/'+id+'/end',{method:'POST',body:command('4')})).data;assert.equal(ended.status,'ENDED');assert.ok(ended.endedAt);
   const assets=ok(await api('/assets?assetId='+asset.id)).data;assert.equal(assets[0].dueStatus,'NO_PLAN');assert.equal(assets[0].planId,null);
   ok(await api('/periods?planId='+id));ok(await api('/progress?planId='+id));
  });
  await run('Materialized/projected dedup, actual period detail and bounded cancelled-work history',async()=>{
   const asset=await f.asset(),p=ok(await api('/plans',{method:'POST',body:create(asset.id,{anchorDate:cal.addDays(f.today,-1)})}),201).data;
   const first=ok(await api('/periods?planId='+p.id+'&'+window()+'&limit=1'));assert.equal(first.pagination.total,8);assert.equal(first.data.length,1);assert.equal(first.data[0].isProjected,false);
   const stored=await owner.maintenancePeriod.findUniqueOrThrow({where:{id:BigInt(first.data[0].id)}});await f.work(stored,'CANCELLED');await f.work(stored,'CANCELLED');
   const detail=ok(await api('/periods/'+stored.id+'?workLimit=1')).data;assert.equal(detail.cancelledWorks.pagination.total,2);assert.equal(detail.cancelledWorks.data.length,1);assert.ok(detail.currentWork);
   const future=ok(await api('/periods?planId='+p.id+'&'+window(cal.addDays(f.today,8),cal.addDays(f.today,8)))).data[0];
   assert.equal(future.id,null);assert.equal(future.periodCode,null);assert.equal(future.workId,null);assert.equal(future.isProjected,true);assert.equal(future.logicalIdentity.planId,p.id);
   bad(await api('/plans/'+p.id+'/end',{method:'POST',body:command()}),409,'INVALID_STATE');
  });
  await run('Progress aggregates complete filter/window, excludes NA from planned and never completes CANCELLED work',async()=>{
   const b=await f.plan({distance:-2});await f.period(b,1,'COMPLETED');await f.period(b,2,'NOT_APPLICABLE');const p=await f.period(b,3);await f.work(p,'CANCELLED');
   const q='planId='+b.plan.id+'&'+window(cal.addDays(f.today,-1),cal.addDays(f.today,1));
   assert.equal(ok(await api('/periods?'+q+'&limit=1')).pagination.total,3);
   const data=ok(await api('/progress?'+q)).data;assert.equal(data.total,3);assert.equal(data.planned,2);assert.equal(data.completed,1);assert.equal(data.notApplicable,1);assert.equal(data.completionRate,50);assert.equal(data.statusCounts.UPCOMING,1);
   bad(await api('/progress?'+q+'&page=1'),400,'VALIDATION_ERROR');
  });
  await run('NO_PLAN is independent of window; PAUSED retains virtual overdue debt and next future remains separate',async()=>{
   const b=await f.plan({state:'PAUSED',distance:-5});await f.pause(b,cal.addDays(f.today,-2));const empty=await f.asset();
   const row=ok(await api('/assets?assetId='+b.asset.id)).data[0];assert.equal(row.planStatus,'PAUSED');assert.equal(row.dueStatus,'OVERDUE');assert.equal(row.hasOutstandingObligations,true);assert.equal(row.nextFutureDueDate,null);
   const none=ok(await api('/assets?assetId='+empty.id+'&dueStatus=NO_PLAN')).data[0];assert.equal(none.planStatus,'NO_PLAN');
   const future=await f.plan({distance:100});assert.equal(ok(await api('/periods?assetId='+future.asset.id+'&'+window())).pagination.total,0);assert.equal(ok(await api('/assets?assetId='+future.asset.id)).data[0].planStatus,'ACTIVE');
  });
  await run('HTTP validation covers canonical IDs/dates/query/body/checklist and rejects oversized input',async()=>{
   for(const path of ['/plans/01','/plans/9223372036854775808','/periods/null','/plans?page=1&page=2','/plans?include=asset&include=asset','/plans?limit=101','/periods?from=2026-02-30&to=2026-03-01','/periods?from=2026-01-01','/periods?from=2026-01-01&to=2027-01-02','/progress?include=asset'])bad(await api(path),400,'VALIDATION_ERROR');
   const a=await f.asset();for(const patch of [{assetId:'bad'},{assetId:'1\n'},{anchorDate:'2027-02-29'},{status:'ACTIVE'},{checklist:[]},{intervalValue:'1'}])bad(await api('/plans',{method:'POST',body:{...create(a.id),...patch}}),400,'VALIDATION_ERROR');
   bad(await api('/plans',{method:'POST',body:'{'}),400,'MALFORMED_JSON');bad(await api('/plans',{method:'POST',body:{x:'x'.repeat(256*1024)}}),413,'PAYLOAD_TOO_LARGE');bad(await api('/plans',{method:'POST',body:'{}',headers:{'content-type':'application/xml'}}),415,'UNSUPPORTED_MEDIA_TYPE');
   assert.equal((await api('/plans',{method:'DELETE'})).status,405);
   const raw=await new Promise((done,reject)=>{const r=http.request(f.server.base+'/api/maintenance/plans',{method:'GET',headers:{Authorization:'Bearer '+f.auth.token(actor.user),'Content-Length':'2'}},reply=>{const chunks=[];reply.on('data',d=>chunks.push(d));reply.on('end',()=>done({status:reply.statusCode,json:JSON.parse(Buffer.concat(chunks).toString()),text:'raw GET body',headers:new Headers(reply.headers)}));});r.on('error',reject);r.end('{}');});bad(raw,400,'VALIDATION_ERROR');
  });
  await run('Read/manage/progress are independent, ADMIN has no bypass even with stale seeded grants',async()=>{
   const manage=await f.user('NVKT',['maintenance.plan.manage']),read=await f.user('NVQLTS',['maintenance.read']),progress=await f.user('NVKT',['maintenance.progress.read']),admin=await f.user('ADMIN',permissions);
   bad(await api('/plans',{who:manage}),403,'FORBIDDEN');bad(await api('/progress',{who:manage}),403,'FORBIDDEN');ok(await api('/plans',{who:read}));bad(await api('/progress',{who:read}),403,'FORBIDDEN');
   ok(await api('/progress',{who:progress}));bad(await api('/plans',{who:progress}),403,'FORBIDDEN');for(const path of ['/plans','/progress'])bad(await api(path,{who:admin}),403,'FORBIDDEN');
   const a=await f.asset();ok(await api('/plans',{method:'POST',who:manage,body:create(a.id)}),201);
  });
  for(const field of ['expiresAt','revokedAt','isActive'])await run('Actual '+field+' grant state denies read and progress',async()=>{
   const who=await f.user('NVKT',['maintenance.read','maintenance.progress.read']);for(const e of who.edges)await owner.permissionScopeGrant.update({where:{id:e.grant.id},data:{[field]:field==='isActive'?false:new Date('2001-01-01T00:00:00Z')}});
   for(const path of ['/plans','/periods','/assets','/progress'])bad(await api(path,{who}),403,'FORBIDDEN');
  });
  for(const [scope,targets] of [['ALL',{}],['DEPARTMENT',{departmentId:f.dep.id}],['DEPARTMENT_TREE',{departmentId:f.dep.id}],['LOCATION',{locationId:f.location.id}],['LOCATION_TREE',{locationId:f.location.id}],['SELF',{}]])await run('Six scopes: '+scope+' applied before pagination, detail and aggregate',async()=>{
   const who=await f.user('NVKT',['maintenance.read','maintenance.progress.read'],scope,targets),asset=await f.asset({departmentId:scope==='DEPARTMENT_TREE'?f.child.id:f.dep.id,locationId:scope==='LOCATION_TREE'?f.locationChild.id:f.location.id,custodianId:scope==='SELF'?who.id:null}),inside=await f.plan({asset,distance:0});
   assert.equal(ok(await api('/plans?assetId='+asset.id,{who})).pagination.total,1);assert.ok(ok(await api('/progress?assetId='+asset.id,{who})).data.planned>0);
   if(scope!=='ALL'){const outside=await f.plan({asset:await f.asset({departmentId:f.outside.id,locationId:null,custodianId:null}),distance:0}),p=await f.period(outside,1);
    bad(await api('/plans/'+outside.plan.id,{who}),404,'MAINTENANCE_NOT_FOUND');bad(await api('/periods/'+p.id,{who}),404,'MAINTENANCE_NOT_FOUND');
    assert.equal(ok(await api('/periods?assetId='+outside.asset.id,{who})).pagination.total,0);assert.equal(ok(await api('/assets?assetId='+outside.asset.id,{who})).pagination.total,0);assert.equal(ok(await api('/progress?planId='+outside.plan.id,{who})).data.total,0);
   }
  });
  await run('Independent asset include scope intersection and profile-search anti-oracle',async()=>{
   const who=await f.user('NVKT',['maintenance.read','asset.read']),edge=who.edges.find(x=>x.p.permissionCode==='asset.read');await owner.permissionScopeGrant.update({where:{id:edge.grant.id},data:{scopeType:'DEPARTMENT',departmentId:f.dep.id}});
   const inside=await f.plan(),outside=await f.plan({asset:await f.asset({departmentId:f.outside.id})});
   const a=ok(await api('/plans?assetId='+inside.asset.id+'&include=asset',{who})).data[0];assert.equal(a.asset.id,inside.asset.id.toString());assert.deepEqual(Object.keys(a.asset).sort(),['assetCode','assetName','id']);
   assert.equal(ok(await api('/plans?assetId='+outside.asset.id+'&include=asset',{who})).data[0].asset,null);
   assert.equal(ok(await api('/assets?q='+outside.asset.assetCode,{who})).pagination.total,0);assert.equal(ok(await api('/assets?q='+inside.asset.assetCode,{who})).pagination.total,1);
   assert.equal(ok(await api('/assets?q='+inside.asset.assetCode)).pagination.total,0);
  });
  await run('Asset include technical errors propagate and consistent RR snapshot protects count/items',async()=>{
   class Broken extends Authorization{async authorize(tx,who,permission){if(permission==='asset.read')throw new AppError('Synthetic profile failure',500,'INTERNAL_SERVER_ERROR');return super.authorize(tx,who,permission);}}
   const repo=new Repository();await assert.rejects(new Queries(f.db,repo,new Broken(undefined,repo)).listAssets(actor,{include:'asset',assetId:(await f.asset()).id.toString()}),e=>e.code==='INTERNAL_SERVER_ERROR');
   const dep=await owner.department.create({data:{departmentCode:'RR-API',departmentName:'Synthetic'}});await f.asset({departmentId:dep.id});let inserted;
   class SnapshotRepo extends Repository{async assetPage(tx,where,page,limit){const total=await tx.asset.count({where});inserted=await f.asset({departmentId:dep.id});const items=await tx.asset.findMany({where,orderBy:{id:'asc'},skip:(page-1)*limit,take:limit,select:{id:true}});return[total,items];}}
   const result=await new Queries(f.db,new SnapshotRepo()).listAssets(actor,{departmentId:dep.id.toString()});assert.equal(result.pagination.total,1);assert.equal(result.data.length,1);assert.ok(result.data.every(x=>x.assetId!==inserted.id.toString()));
  });
  await run('GET projections/histories/aggregates never write business data',async()=>{
   const b=await f.plan({distance:0}),p=await f.period(b,1),before=await snapshot();for(const path of ['/plans/'+b.plan.id,'/periods?planId='+b.plan.id,'/periods/'+p.id,'/assets?assetId='+b.asset.id,'/progress?planId='+b.plan.id])ok(await api(path));assert.deepEqual(await snapshot(),before);
  });
  await run('Resume incomplete and End virtual/CANCELLED debt return409 without partial writes',async()=>{
   const b=await f.plan({state:'PAUSED',distance:-250});await f.pause(b,f.today);let before=await snapshot();bad(await api('/plans/'+b.plan.id+'/resume',{method:'POST',body:command()}),409,'INVALID_STATE');assert.deepEqual(await snapshot(),before);
   const virtual=await f.plan({distance:-3});before=await snapshot();bad(await api('/plans/'+virtual.plan.id+'/end',{method:'POST',body:command()}),409,'INVALID_STATE');assert.deepEqual(await snapshot(),before);
   const cancelled=await f.plan({distance:-1}),p=await f.period(cancelled,1);await f.work(p,'CANCELLED');before=await snapshot();bad(await api('/plans/'+cancelled.plan.id+'/end',{method:'POST',body:command()}),409,'INVALID_STATE');assert.deepEqual(await snapshot(),before);
  });
  await run('BIGINT IDs beyond Number precision remain exact on actual HTTP paths and DTOs',async()=>{
   const asset=await f.asset(),plan=await owner.maintenancePlan.create({data:{id:9007199254740993n,assetId:asset.id,planCode:'HTTP-BIGINT',name:'BIGINT fixture',createdBy:actor.id,updatedBy:actor.id}});
   const anchor=cal.addDays(f.today,7),revision=await owner.maintenancePlanRevision.create({data:{planId:plan.id,revisionNo:1,effectiveSequenceNo:1,firstOccurrenceIndex:1,anchorDate:new Date(anchor+'T00:00:00Z'),effectiveFrom:new Date(anchor+'T00:00:00Z'),intervalValue:1,intervalUnit:'DAY',checklist:create(asset.id).checklist,reason:'Synthetic',createdBy:actor.id}});
   const p=await f.period({plan,asset,revision,anchor},1,'OPEN',{id:9007199254740995n});assert.equal(ok(await api('/plans/'+plan.id)).data.id,'9007199254740993');assert.equal(ok(await api('/periods/'+p.id)).data.id,'9007199254740995');
   assert.equal(ok(await api('/plans/'+plan.id,{method:'PATCH',body:{...command(),name:'Exact'}})).data.id,'9007199254740993');
  });
  await run('Projection50000 and metadata5000 overflow return safe400 with no partial totals',async()=>{
   const dep=await owner.department.create({data:{departmentCode:'BUDGET-API',departmentName:'Synthetic'}});for(let i=0;i<138;i++)await f.plan({asset:await f.asset({departmentId:dep.id}),distance:-1});
   const r=bad(await api('/progress?departmentId='+dep.id+'&'+window(f.today,cal.addDays(f.today,365))),400,'VALIDATION_ERROR');assert.equal(r.error.details.budget,'OCCURRENCES');assert.ok(!('data'in r));
   const b=await f.plan({distance:0});await f.populate(b,5000,'COMPLETED');const m=bad(await api('/periods?planId='+b.plan.id),400,'VALIDATION_ERROR');assert.equal(m.error.details.budget,'METADATA');assert.ok(!('pagination'in m));
  });
  await run('Plan population limit1000 uses limit+1 and fails before returning truncated aggregates',async()=>{
   const dep=await owner.department.create({data:{departmentCode:'PLAN-CAP-API',departmentName:'Synthetic'}});
   for(let i=0;i<1001;i++)await f.plan({asset:await f.asset({departmentId:dep.id}),distance:100});
   const r=bad(await api('/progress?departmentId='+dep.id),400,'VALIDATION_ERROR');assert.equal(r.error.details.budget,'PLANS');assert.ok(!('data'in r));
  });
 }finally{writeFileSync('docs/reports/evidence/MAINTENANCE-MVP-03/native.json',JSON.stringify(evidence,null,2)+'\n');await f.close();}
});
