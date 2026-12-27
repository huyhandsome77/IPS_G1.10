import '../allocation/register.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname,join} from 'node:path';
import {Script} from 'node:vm';
const require=createRequire(import.meta.url),yaml=require('js-yaml'),Ajv=require('ajv');
const spec=yaml.load(readFileSync('docs/api/openapi.yaml','utf8'));
const collection=JSON.parse(readFileSync('postman/Maintenance-API.postman_collection.json','utf8'));
const environment=JSON.parse(readFileSync('postman/IPS-Shared.template.json','utf8'));
const schema=require('../../src/modules/maintenance/maintenance.schema.ts');
const {businessDate}=require('../../src/modules/maintenance/maintenance.calendar.ts');
const api=[['get','/plans','maintenance.read','PlanListQuery'],['post','/plans','maintenance.plan.manage','CreatePlanSchema'],['get','/plans/{id}','maintenance.read','PlanDetailQuery'],['patch','/plans/{id}','maintenance.plan.manage','UpdatePlanSchema'],...['pause','resume','end'].map(a=>['post','/plans/{id}/'+a,'maintenance.plan.manage','LifecycleSchema']),['get','/periods','maintenance.read','PeriodListQuery'],['get','/periods/{id}','maintenance.read','PeriodDetailQuery'],['get','/assets','maintenance.read','AssetMaintenanceQuery'],['get','/progress','maintenance.progress.read','ProgressQuery']];
const ajv=new Ajv({allErrors:true,unknownFormats:'ignore',logger:false});
ajv.addFormat('date',v=>{try{return v.length===10&&businessDate(v)===v;}catch{return false;}});
ajv.addFormat('date-time',v=>/Z$/.test(v)&&Number.isFinite(Date.parse(v)));
const validators=new Map();
const validateRef=(name,value)=>{if(!validators.has(name))validators.set(name,ajv.compile({components:{schemas:spec.components.schemas},$ref:'#/components/schemas/'+name}));const fn=validators.get(name);assert.equal(fn(value),true,JSON.stringify(fn.errors));};
function leaves(items,out=[]){for(const i of items){if(i.item)leaves(i.item,out);else out.push(i);}return out;}
const requests=leaves(collection.item);
function operationFor(request){const path=('/'+request.url.path.slice(2).join('/')).replace(/^\/(plans|periods)\/[^/]+/,'/$1/{id}');return spec.paths['/api/maintenance'+path]?.[request.method.toLowerCase()];}

test('Maintenance OpenAPI preserves 11 Plan operations within 28 total, with matching routes and query fields',()=>{
 const found=Object.entries(spec.paths).filter(([p])=>p.startsWith('/api/maintenance')).flatMap(([p,x])=>Object.keys(x).map(m=>[m,p]));assert.equal(found.length,28);
 for(const [method,path,permission,input]of api){const op=spec.paths['/api/maintenance'+path][method];assert.equal(op['x-required-permission'],permission);assert.equal(op.security.length,1);
 const file='src/app/api/maintenance'+path.replace('{id}','[id]')+'/route.ts';assert.match(readFileSync(file,'utf8'),new RegExp('export const '+method.toUpperCase()+'\\b'));
 if(method==='get')assert.deepEqual(op.parameters.filter(x=>x.in==='query').map(x=>x.name).sort(),Object.keys(schema[input].shape).sort());
 else{assert.equal(op.requestBody['x-max-bytes'],262144);assert.deepEqual(Object.keys(schema[input].shape).sort(),Object.keys(spec.components.schemas[op.requestBody.content['application/json'].schema.$ref.split('/').at(-1)].properties).sort());}
 }
});
test('OpenAPI references resolve globally, IDs are unique, and every Maintenance component compiles',()=>{
 assert.equal(spec.openapi,'3.1.0');const ids=[];
 function visit(x){if(!x||typeof x!=='object')return;if(x.$ref){assert.ok(x.$ref.startsWith('#/'));assert.notEqual(x.$ref.slice(2).split('/').map(k=>k.replaceAll('~1','/').replaceAll('~0','~')).reduce((a,k)=>a?.[k],spec),undefined,x.$ref);}Object.values(x).forEach(visit);}visit(spec);
 for(const x of Object.values(spec.paths))for(const [m,op]of Object.entries(x))if(/^(get|post|patch|delete|put|head|options)$/.test(m))ids.push(op.operationId);
 assert.equal(new Set(ids).size,ids.length);
 for(const name of Object.keys(spec.components.schemas).filter(n=>n.startsWith('Maintenance')))ajv.compile({components:{schemas:spec.components.schemas},$ref:'#/components/schemas/'+name});
});
test('All documented Maintenance response and request examples match schemas and actual Zod inputs',()=>{
 for(const [method,path,,input]of api){const op=spec.paths['/api/maintenance'+path][method];for(const r of Object.values(op.responses)){const c=r.content['application/json'],name=c.schema.$ref.split('/').at(-1);if(c.example)validateRef(name,c.example);for(const e of Object.values(c.examples??{}))validateRef(name,e.value);}
 if(op.requestBody){const c=op.requestBody.content['application/json'];validateRef(c.schema.$ref.split('/').at(-1),c.example);assert.equal(schema[input].safeParse(c.example).success,true,method+path);}}
});
test('Examples preserve rename semantics and match FE/Postman saved responses without changing business source',()=>{
 const op=spec.paths['/api/maintenance/plans/{id}'].patch,input=op.requestBody.content['application/json'].example,response=op.responses[200].content['application/json'].example;
 assert.equal(response.data.name,input.name);assert.equal(response.data.version,(BigInt(input.expectedVersion)+1n).toString());assert.equal(response.data.revisionNo,input.expectedRevisionNo);assert.ok(Date.parse(response.data.updatedAt)>Date.parse(response.data.createdAt));
 const saved=requests.find(x=>x.name.startsWith('MAINT-04:')).response[0];assert.deepEqual(JSON.parse(saved.body),response);
 const guide=readFileSync('docs/api/MAINTENANCE-API-INTEGRATION.md','utf8'),section=guide.split('<summary>PATCH /api/maintenance/plans/{id}')[1].split('</details>')[0];
 assert.deepEqual(JSON.parse(section.match(/Response HTTP 200:\s*```json\s*([\s\S]*?)\s*```/)[1]),response);
 const created=spec.paths['/api/maintenance/plans'].post.responses[201].content['application/json'].example.data;assert.equal(created.status,'ACTIVE');assert.equal(created.version,'1');assert.equal(created.revisionNo,1);
 for(const [action,state]of [['pause','PAUSED'],['resume','ACTIVE'],['end','ENDED']]){const x=spec.paths['/api/maintenance/plans/{id}/'+action].post;assert.equal(x.responses[200].content['application/json'].example.data.status,state);assert.equal(x.responses[200].content['application/json'].example.data.version,(BigInt(x.requestBody.content['application/json'].example.expectedVersion)+1n).toString());}
});
test('Canonical BIGINT, Gregorian dates, strict DTOs, projected null identity and checklist key semantics',()=>{
 assert.deepEqual(spec.components.schemas.MaintenanceAudit.properties.entityType.enum,['PLAN','REVISION','PERIOD','WORK','PAUSE','INSPECTION','RESULT']);
 const id=ajv.compile(spec.components.schemas.NotificationId);
 for(const v of ['0','01','+1','1\n','9223372036854775808',1])assert.equal(id(v),false);
 for(const v of ['1','9007199254740993','9223372036854775807'])assert.equal(id(v),true);
 const response=structuredClone(spec.paths['/api/maintenance/periods'].get.responses[200].content['application/json'].example),p=response.data[0];
 Object.assign(p,{id:null,periodCode:null,workId:null,isProjected:true});validateRef('MaintenancePeriodListResponse',response);
 const validate=ajv.compile({components:{schemas:spec.components.schemas},$ref:'#/components/schemas/MaintenancePeriodListResponse'});p.id='1';assert.equal(validate(response),false);p.id=null;p.proof={};assert.equal(validate(response),false);
 const body=structuredClone(spec.paths['/api/maintenance/plans'].post.requestBody.content['application/json'].example);body.checklist.push({...body.checklist[0]});assert.equal(schema.CreatePlanSchema.safeParse(body).success,false);
 for(const anchorDate of ['0000-01-01','2027-02-29','2026-12-24\n'])assert.equal(schema.CreatePlanSchema.safeParse({...body,checklist:body.checklist.slice(0,1),anchorDate}).success,false);
});
test('Postman24 requests cover11 operations, strict statuses/scripts and only shared blank variables',()=>{
 assert.equal(requests.length,24);assert.equal(collection.info.schema,'https://schema.getpostman.com/json/collection/v2.1.0/collection.json');assert.equal(collection.variable,undefined);assert.equal(collection.auth.bearer[0].value,'{{accessToken}}');
 const keys=new Set(environment.values.map(x=>x.key));assert.equal(keys.size,environment.values.length);
 for(const x of environment.values.filter(x=>/password|token|email/i.test(x.key)))assert.equal(x.value,'',x.key);
 for(const k of ['allowWriteTests','databaseIsolatedConfirmed'])assert.equal(environment.values.find(x=>x.key===k).value,'false');
 for(const x of requests){assert.deepEqual(x.event.map(e=>e.listen),['prerequest','test']);for(const e of x.event)new Script(e.script.exec.join('\n'));for(const [,k]of JSON.stringify(x).matchAll(/\{\{(\w+)\}\}/g))assert.ok(keys.has(k),k);const source=x.event[1].script.exec.join('\n');assert.match(source,/to.have.status\(\d+\)/);
 const saved=x.response[0],r=operationFor(x.request).responses[saved.code],value=JSON.parse(saved.body);validateRef(r.content['application/json'].schema.$ref.split('/').at(-1),value);const code=source.match(/j.error.code\)\.to.equal\(['"]([A-Z_]+)['"]\)/)?.[1];if(code)assert.equal(value.error.code,code);}
 assert.equal(new Set(requests.slice(0,11).map(x=>x.request.method+' '+operationFor(x.request).operationId)).size,11);
});

if(process.env.MAINTENANCE_DOC_HTTP==='1')test('Maintenance documentation: actual24-request Newman E2E against exact stage12 HTTP with no skipped requests',{timeout:600000},async()=>{
 const {httpFixture}=await import('./api-mvp.http.fixture.mjs'),{cal}=await import('./bounded-metadata.fixture.mjs');
 const f=await httpFixture(),checks=[],record={engine:'Newman',cases:checks};
 try{
 let newman;try{newman=require('newman');}catch{newman=require(join(dirname(process.execPath),'node_modules/newman'));}
 record.version=newman.version??'6.2.3';
 const actor=await f.user('NVKT',['maintenance.read','maintenance.plan.manage','maintenance.progress.read','asset.read']),admin=await f.user('ADMIN',[]),outside=await f.user('NVKT',['maintenance.read'],'DEPARTMENT',{departmentId:f.outside.id});
 const asset=await f.asset(),end=await f.plan({distance:8}),debt=await f.plan({distance:-1});const p=await f.period(debt,1);await f.work(p,'UNASSIGNED');
 const vars={baseUrl:f.server.base,isolatedTestBaseUrl:f.server.base,autoLogin:'false',allowWriteTests:'true',databaseIsolatedConfirmed:'true',testTarget:'isolated-test',assetId:String(asset.id),anchorDate:cal.addDays(f.today,-1),fromDate:f.today,toDate:cal.addDays(f.today,7),endPlanId:String(end.plan.id),endExpectedVersion:'1',endExpectedRevisionNo:'1',debtPlanId:String(debt.plan.id),debtExpectedVersion:'1',debtExpectedRevisionNo:'1',accessToken:f.auth.token(actor.user),adminToken:f.auth.token(admin.user),otherUserToken:f.auth.token(outside.user)};
 const localEnvironment={...environment,values:environment.values.map(x=>({...x,value:vars[x.key]??x.value}))};
 // Credentials/JWT remain in memory only. Never serialize Newman summary,
 // request headers, environment, tokens, or reporter exports to evidence.
 const summary=await new Promise((resolve,reject)=>newman.run({collection,environment:localEnvironment,reporters:[],silent:true,timeoutRequest:60000,timeoutScript:10000},(error,s)=>error?reject(error):resolve(s)));
 for(const execution of summary.run.executions){const item=requests.find(x=>x.name===execution.item.name),op=operationFor(item.request),status=execution.response?.code;assert.ok(status,'Request was skipped: '+execution.item.name);
 const r=op.responses[status];assert.ok(r,execution.item.name+': undocumented HTTP '+status);const response=JSON.parse(execution.response.stream.toString());validateRef(r.content['application/json'].schema.$ref.split('/').at(-1),response);
 checks.push({name:execution.item.name,status,schemaPass:true,assertions:execution.assertions?.length??0});}
 record.requests=summary.run.stats.requests;record.assertions=summary.run.stats.assertions;record.failureCount=summary.run.failures.length;record.failures=summary.run.failures.map(x=>({name:x.error?.test??x.source?.name??'failure',message:x.error?.message??'Unknown failure'}));
 assert.equal(summary.run.executions.length,24,'Missing or skipped requests');assert.equal(summary.run.stats.requests.total,24);assert.equal(summary.run.failures.length,0,JSON.stringify(record.failures));
 const created=await f.owner.maintenancePlan.findFirstOrThrow({where:{assetId:asset.id}});
 // Additional actual responses exercise nullable virtual identity, include
 // projection and history DTO fields omitted by a simple list sample.
 for(const path of ['/plans/'+created.id+'?include=asset','/periods?planId='+created.id+'&from='+cal.addDays(f.today,8)+'&to='+cal.addDays(f.today,12)+'&include=asset','/assets?assetId='+end.asset.id]){
 const r=await f.api(path,{who:actor});assert.equal(r.status,200);const name=path.startsWith('/plans/')?'MaintenancePlanDetailResponse':path.startsWith('/periods?')?'MaintenancePeriodListResponse':'MaintenanceAssetListResponse';validateRef(name,r.json);checks.push({path:path.split('?')[0],status:200,schemaPass:true});}
 const endRows=await f.owner.maintenancePlan.findUniqueOrThrow({where:{id:end.plan.id}});assert.equal(endRows.status,'ENDED');record.endFixtureSeparated=true;record.tokensPersisted=false;
 }finally{writeFileSync('docs/reports/evidence/MAINTENANCE-MVP-05/http.json',JSON.stringify(record,null,2)+'\n');await f.close();}
});
