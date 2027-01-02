import '../allocation/register.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {Script} from 'node:vm';
import {workResultOperations,workResultExamples,synchronizeWorkResultOpenApi} from '../../scripts/sync-maintenance-work-result-openapi.mjs';
const require=createRequire(import.meta.url),yaml=require('js-yaml'),Ajv=require('ajv');
const input=require('../../src/modules/maintenance/maintenance-work.schema.ts');
const spec=yaml.load(readFileSync('docs/api/openapi.yaml','utf8'));
const collection=JSON.parse(readFileSync('postman/Maintenance-Work-Result-API.postman_collection.json','utf8'));
const ajv=new Ajv({allErrors:true,unknownFormats:'ignore',logger:false});
const validate=name=>ajv.compile({components:{schemas:spec.components.schemas},$ref:'#/components/schemas/'+name});

test('Work/Result OpenAPI matches 17 operations and query whitelists; generation is stable',()=>{
 assert.deepEqual(synchronizeWorkResultOpenApi(true),{operations:17,mode:'check'});
 assert.equal(workResultOperations.length,17);
 for(const [method,path,, ,permission,schema,response]of workResultOperations){
  const op=spec.paths['/api/maintenance'+path][method];assert.equal(op['x-required-permission'],permission);
  assert.deepEqual(op.security,[{SupabaseBearer:[]}]);validate(response);
  assert.match(readFileSync('src/app/api/maintenance'+path.replace('{id}','[id]')+'/route.ts','utf8'),new RegExp('export const '+method.toUpperCase()+'\\b'));
  if(method==='get'&&schema)assert.deepEqual(op.parameters.filter(x=>x.in==='query').map(x=>x.name).sort(),Object.keys(input[schema].shape).sort());
  if(op.requestBody)assert.equal(op.requestBody['x-max-bytes'],262144);
  assert.ok(op.responses[415]);
  for(const [status,response]of Object.entries(op.responses)){
   assert.equal(response.headers['Cache-Control'].schema.const,'private, no-store');
   assert.ok(response.headers.Vary);if(status==='401')assert.equal(response.headers['WWW-Authenticate'].schema.const,'Bearer');
  }
 }
});
test('Documented request examples pass actual Zod and OpenAPI; malformed IDs and conditional obligations fail',()=>{
 for(const [name,example]of Object.entries(workResultExamples)){
  assert.equal(input[name].safeParse(example).success,true,name);const fn=validate('Maintenance'+name);assert.equal(fn(example),true,JSON.stringify(fn.errors));
  assert.equal(fn({...example,actorId:'1'}),false,name);
 }
 const fn=validate('MaintenanceResultInput'),sample=workResultExamples.ResultInput;
 for(const patch of [{expectedWorkVersion:'01'},{expectedWorkVersion:'9223372036854775808'},{outcome:'FOLLOW_UP'},
  {outcome:'REPAIR_REQUIRED'},{updateAssetCondition:true},{outstanding:'Not allowed with PASSED'}]){
  assert.equal(input.ResultInput.safeParse({...sample,...patch}).success,false);
  assert.equal(fn({...sample,...patch}),false,JSON.stringify(patch));
 }
 assert.equal(input.ResultInput.safeParse({...sample,items:[...sample.items,...sample.items]}).success,false);
 const assign=validate('MaintenanceAssignWorkInput');assert.equal(assign({...workResultExamples.AssignWorkInput,assignedTo:'1\n'}),false);
 for (const malformed of ['a\n', 'a\r\n', ' a']) {
  assert.equal(input.RequestKey.safeParse(malformed).success,false);
  const body={...workResultExamples.InspectionInput,requestKey:malformed};
  assert.equal(validate('MaintenanceInspectionInput')(body),false);
 }
 for (const malformed of ['1\n', '01', '1e1']) {
  assert.equal(input.WorkResultHistoryQuery.safeParse({page:malformed}).success,false);
  assert.equal(input.AssetResultHistoryQuery.safeParse({limit:malformed}).success,false);
 }
 const condition=workResultExamples.ConditionWorkInput;
 const invalidChecklist={...condition,checklist:[{...condition.checklist[0],label:'Invalid\0label'}]};
 assert.equal(input.ConditionWorkInput.safeParse(invalidChecklist).success,false);
 assert.equal(validate('MaintenanceConditionWorkInput')(invalidChecklist),false);
});
test('Maintenance keeps the execution blocker with Repair core present and handoff unavailable',()=>{
 for(const path of ['/works/{id}/start','/works/{id}/continue','/works/{id}/results'])assert.equal(spec.paths['/api/maintenance'+path].post['x-production-repair-status'],'BLOCKED_FR07');
 const result=spec.paths['/api/maintenance/works/{id}/results'].post;
 assert.deepEqual(result['x-required-permissions-all'],['maintenance.work.execute','maintenance.result.create']);
 assert.equal(result.parameters.find(x=>x.in==='header').name,'Idempotency-Key');
 assert.ok(spec.paths['/api/repairs']?.post);
 assert.equal(spec.paths['/api/repairs/maintenance-handoffs'], undefined);
 assert.equal(spec.paths['/api/repairs/{id}/results'], undefined);
});
test('The repair finding branch accepts source-only data and rejects technical effects', () => {
 const accepts = validate('MaintenanceResultInput');
 const { expectedWorkVersion, performedAt } = workResultExamples.ResultInput;
 const finding = { expectedWorkVersion, performedAt, outcome: 'REPAIR_REQUIRED', defectDescription: 'Synthetic finding' };
 for (const [body, expected] of [
  [finding, true],
  [{...finding, items: [], resolutions: [], updateAssetCondition: false, conditionAfter: 'UNKNOWN'}, true],
  [{...finding, defectDescription: ''}, false],
  [{...finding, defectDescription: 'Invalid\0description'}, false],
  [{...finding, items: workResultExamples.ResultInput.items}, false],
  [{...finding, updateAssetCondition: true}, false],
  [{...finding, conditionAfter: 'BROKEN'}, false],
  [{...finding, conditionEvidence: 'A new assessment'}, false],
  [{...finding, resolutions: [{sourceResultId: '1', disposition: 'RESOLVED', evidence: 'Unverified'}]}, false],
  [{...workResultExamples.ResultInput, items: []}, false],
 ]) {
  assert.equal(input.ResultInput.safeParse(body).success, expected, JSON.stringify(body));
  assert.equal(accepts(body), expected, JSON.stringify(accepts.errors));
 }
});
test('Work/Result collection uses the existing blank shared environment and valid scripts',()=>{
 assert.equal(collection.item.length,26);assert.equal(collection.variable,undefined);
 assert.equal(collection.auth.bearer[0].value,'{{accessToken}}');
 const env=JSON.parse(readFileSync('postman/IPS-Shared.template.json','utf8')),keys=new Set(env.values.map(x=>x.key));
 assert.equal(keys.size,env.values.length);
 for(const row of env.values.filter(x=>/password|token|email/i.test(x.key)))assert.equal(row.value,'',row.key);
 for(const item of collection.item){for(const event of item.event)new Script(event.script.exec.join('\n'));
  for(const [,key]of JSON.stringify(item).matchAll(/\{\{(\w+)\}\}/g))assert.ok(keys.has(key),key);
  assert.match(item.event.find(e=>e.listen==='test').script.exec.join('\n'),/to.have.status\(\d+\)/);
 }
 const coverage=new Set(collection.item.map(x=>x.request.method+' '+x.request.url.path.join('/').replace(/\{\{\w+\}\}/g,'{id}')));
 for(const [method,path]of workResultOperations)assert.ok(coverage.has(method.toUpperCase()+' api/maintenance'+path),method+path);
});
