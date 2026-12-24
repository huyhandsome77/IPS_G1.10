import '../allocation/register.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {NextRequest} from 'next/server.js';
const require=createRequire(import.meta.url),s=require('../../src/modules/maintenance/maintenance.schema.ts');
const {createMaintenanceController}=require('../../src/modules/maintenance/maintenance.controller.ts');
const {queryWindow}=require('../../src/modules/maintenance/maintenance-query.types.ts');
const {UnauthorizedError}=require('../../src/lib/errors.ts');
const list=[{key:'inspect',label:'Inspect',required:true,measurementRequired:false}];
const create={assetId:'1',name:'Synthetic',anchorDate:'2028-01-31',intervalUnit:'MONTH',intervalValue:1,checklist:list};
const context=id=>({params:Promise.resolve({id})});
const request=(path='',method='GET',body,headers={})=>new NextRequest('http://localhost/api/maintenance'+path,{method,...(body!==undefined?{body:typeof body==='string'?body:JSON.stringify(body)}:{}),headers});
function fixture(auth=async()=>1n){const calls=[],plan={id:'1',assetId:'1',status:'ACTIVE',version:'1',revisionNo:1,endedAt:null};
 const fn=name=>async(...args)=>{calls.push(name);if(name==='getPlanDetail')return{...plan,revisions:{data:[],page:1,limit:20,total:0},pauses:{data:[],page:1,limit:20,total:0},audit:{data:[],page:1,limit:20,total:0}};
  if(['listPlans','listPeriods','listAssets'].includes(name))return{data:[],pagination:{page:1,limit:20,total:0,totalPages:0},queryWindow:{from:'2026-01-01',to:'2026-01-31'}};
  return{...plan,generation:{cursor:'private'},proof:'private',argsCount:args.length};};
 const plans=Object.fromEntries(['listPlans','createPlan','getPlanDetail','updatePlan'].map(n=>[n,fn(n)])),life=Object.fromEntries(['pausePlan','resumePlan','endPlan'].map(n=>[n,fn(n)])),reads=Object.fromEntries(['listPeriods','periodDetail','listAssets','progress'].map(n=>[n,fn(n)]));
 return{calls,plans,life,reads,c:createMaintenanceController(plans,life,reads,auth)};}
function protectedHeaders(r){assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(r.headers.get('pragma'),'no-cache');assert.equal(r.headers.get('x-content-type-options'),'nosniff');assert.ok(r.headers.get('vary').toLowerCase().includes('authorization'));if(r.status===401)assert.equal(r.headers.get('www-authenticate'),'Bearer');}
test('Canonical BIGINT and version identifiers reject precision loss and all lexical variants',()=>{
 for(const id of ['0','01','+1','1e3','1.0','1\n',' 1','9223372036854775808',1,null])assert.equal(s.MaintenanceId.safeParse(id).success,false);
 assert.equal(s.MaintenanceId.parse('9007199254740993'),'9007199254740993');
 for(const expectedVersion of ['abc','1\n','01',1])assert.equal(s.UpdatePlanSchema.safeParse({name:'x',reason:'x',expectedRevisionNo:1,expectedVersion}).success,false);
});
test('Create/update/lifecycle reuse checklist validation and forbid client-owned fields',()=>{
 assert.ok(s.CreatePlanSchema.safeParse(create).success);
 for(const patch of [{status:'ACTIVE'},{createdBy:'1'},{anchorDate:'2027-02-29'},{anchorDate:'2028-01-31\n'},{intervalValue:'1'},
  {checklist:[]},{checklist:[...list,...list]},{checklist:[{...list[0],extra:true}]},{checklist:[{...list[0],key:'inspect\n'}]}])assert.equal(s.CreatePlanSchema.safeParse({...create,...patch}).success,false);
 for(const patch of [{action:'PREPARE'},{operationId:'1'},{expectedRevisionNo:0}])assert.equal(s.LifecycleSchema.safeParse({reason:'x',expectedRevisionNo:1,expectedVersion:'1',...patch}).success,false);
});
test('Query allowlists reject implicit coercion, unknown fields and non-paginated progress overrides',()=>{
 assert.deepEqual(s.PlanListQuery.parse({}),{page:1,limit:20});
 for(const q of [{page:'01'},{page:'1.0'},{limit:'101'},{page:'100001'},{actorId:'1'},{include:'asset,asset'}])assert.equal(s.PlanListQuery.safeParse(q).success,false);
 for(const q of [{page:'1'},{limit:'20'},{include:'asset'}])assert.equal(s.ProgressQuery.safeParse(q).success,false);
 for(const q of [{from:'2026-01-01'},{from:'2026-01-02',to:'2026-01-01'},{from:'2026-01-01',to:'2027-01-02'}])assert.equal(s.PeriodListQuery.safeParse(q).success,false);
});
test('Default61/max366-day windows clamp Gregorian boundaries',()=>{
 assert.deepEqual(queryWindow({},'0001-01-01'),{from:'0001-01-01',to:'0001-01-31'});
 assert.deepEqual(queryWindow({},'9999-12-31'),{from:'9999-12-01',to:'9999-12-31'});
 assert.deepEqual(queryWindow({from:'2028-01-01',to:'2028-12-31'},'2028-01-01'),{from:'2028-01-01',to:'2028-12-31'});
 assert.throws(()=>queryWindow({from:'2028-01-01'},'2028-01-01'));
});
test('All eleven controller operations delegate; write DTO strips internal generation/proof fields',async()=>{
 const f=fixture(),command={reason:'x',expectedVersion:'1',expectedRevisionNo:1};
 for(const [name,method,path,body] of [['listPlans','GET','/plans'],['createPlan','POST','/plans',create],['planDetail','GET','/plans/1'],['updatePlan','PATCH','/plans/1',{...command,name:'new'}],['pause','POST','/plans/1/pause',command],['resume','POST','/plans/1/resume',command],['end','POST','/plans/1/end',command],['listPeriods','GET','/periods'],['periodDetail','GET','/periods/1'],['listAssets','GET','/assets'],['progress','GET','/progress']]){
  const r=await f.c[name](request(path,method,body),context('1'));assert.equal(r.status,name==='createPlan'?201:200);protectedHeaders(r);const data=await r.json();assert.equal(data.success,true);
  if(['createPlan','updatePlan','pause','resume','end'].includes(name)){assert.ok(!('generation'in data.data));assert.ok(!('proof'in data.data));}
 }
 assert.equal(f.calls.length,11);
});
test('Auth precedes validation and every failure receives protected headers',async()=>{
 const f=fixture(async()=>{throw new UnauthorizedError('Required','AUTH_REQUIRED');});const r=await f.c.createPlan(request('/plans','POST','{'));assert.equal(r.status,401);protectedHeaders(r);assert.equal(f.calls.length,0);
});
test('Duplicate queries, unknown IDs and oversized/media-invalid JSON never call services',async()=>{
 const f=fixture();for(const path of ['/plans?page=1&page=2','/plans?unknown=1']){const r=await f.c.listPlans(request(path));assert.equal(r.status,400);protectedHeaders(r);}
 let r=await f.c.planDetail(request('/plans/abc'),context('abc'));assert.equal(r.status,400);
 r=await f.c.createPlan(request('/plans','POST',JSON.stringify({x:'x'.repeat(256*1024)})));assert.equal(r.status,413);
 r=await f.c.createPlan(request('/plans','POST','{}',{'content-type':'application/xml'}));assert.equal(r.status,415);
 assert.equal(f.calls.length,0);
});
test('Unexpected storage failures are sanitized rather than exposing SQL/payloads',async()=>{
 const f=fixture();f.plans.listPlans=async()=>{throw Error('Synthetic SQL sensitive-payload');};const r=await f.c.listPlans(request('/plans'));assert.equal(r.status,500);protectedHeaders(r);assert.ok(!JSON.stringify(await r.json()).includes('sensitive-payload'));
});
