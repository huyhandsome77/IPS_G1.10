import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,writeFileSync,symlinkSync,unlinkSync,rmSync,realpathSync,existsSync,readFileSync,readdirSync} from 'node:fs';
import {join,dirname,basename} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {serviceFixture,checklist} from './work-result.service.fixture.mjs';
import {localAuth,freePort} from '../asset-qr/local-auth.mjs';
import {cleanEnv,root} from './work-result-foundation.fixture.mjs';
const require=createRequire(import.meta.url),yaml=require('js-yaml'),Ajv=require('ajv');

test('Work/Result routes: actual HTTP, SDK-verified Bearer, strict validation and production repair fail-closed',{timeout:600000},async t=>{
 const out=process.env.MAINTENANCE_WORK_RESULT_EVIDENCE_DIR??join(root,'docs/reports/evidence/MAINTENANCE-WORK-RESULT-STEP-03');mkdirSync(out,{recursive:true});
 const f=await serviceFixture(),report={provider:'Existing local signed-token provider via unchanged production Supabase SDK verifier; live Supabase Auth NOT RUN',repair:'Production UNKNOWN; no repair bypass in HTTP server',checks:[],requests:[]};
 const spec=yaml.load(readFileSync(join(root,'docs/api/openapi.yaml'),'utf8')),ajv=new Ajv({allErrors:true,unknownFormats:'ignore',logger:false}),validators=new Map();
 function validateResponse(path,method,status,value){
  const prefix = path.startsWith('/api/') ? '' : '/api/maintenance';
  const key=prefix+path.split('?')[0].replace(/\/\d+(?=\/|$)/g,'/{id}');
  const schema=spec.paths[key]?.[method.toLowerCase()]?.responses[status]?.content?.['application/json']?.schema;
  assert.ok(schema,'Undocumented response '+method+' '+key+' '+status);
  const ref=schema.$ref;if(!validators.has(ref))validators.set(ref,ajv.compile({components:{schemas:spec.components.schemas},...schema}));
  const validate=validators.get(ref);assert.equal(validate(value),true,JSON.stringify(validate.errors));
 }
 let auth,child,exited,dir;const fingerprints=[],links=[];
 const save=()=>writeFileSync(join(out,'http-results.json'),JSON.stringify(report,null,2)+'\n');
 const check=(name,fn)=>t.test(name,async()=>{try{await fn();report.checks.push({name,status:'PASS'});}catch(e){report.checks.push({name,status:'FAIL',message:e.message});throw e;}finally{save();}});
 try{
  report.repairFindingMigration=f.migrate(15);
  const own=await f.asset(),foreign=await f.condition(f.other),started=await f.started(),continued=await f.started();
  const history=await f.service.recordResult(f.tech.actor,BigInt(started.work.id),'http-seed-followup',{expectedWorkVersion:started.work.version,performedAt:new Date().toISOString(),content:'Synthetic',items:[{key:'inspect',completed:true,measurement:1}],outcome:'FOLLOW_UP',conditionAfter:'UNKNOWN',outstanding:'Synthetic outstanding'});
  const periodic=await f.periodic(),cancelled=await f.service.cancelWork(f.manager.actor,periodic.work.id,{expectedWorkVersion:String(periodic.work.lockVersion),reason:'Synthetic'});
  const admin=await f.user('ADMIN',[]);
  auth=await localAuth();dir=mkdtempSync(join(root,'archive/maintenance-work-result-http-'));mkdirSync(join(dir,'src/app/api'),{recursive:true});
  for(const p of ['src/modules','src/lib','src/app/api/_lib','src/app/api/maintenance','src/app/api/notifications']){mkdirSync(dirname(join(dir,p)),{recursive:true});cpSync(join(root,p),join(dir,p),{recursive:true});}
  const walk=p=>{for(const x of readdirSync(p,{withFileTypes:true})){const f=join(p,x.name);if(x.isDirectory())walk(f);else if(x.name.endsWith('.ts')){const relative=f.slice(root.length+1),hash=createHash('sha256').update(readFileSync(f)).digest('hex');assert.equal(createHash('sha256').update(readFileSync(join(dir,relative))).digest('hex'),hash);fingerprints.push({path:relative,sha256:hash});}}};
  // Keep source verification separate from the generated-client bootstrap below.
  walk(join(root,'src/modules/maintenance'));walk(join(root,'src/app/api/maintenance'));
  for(const p of ['src/lib/auth.ts','src/lib/security/supabase.ts','src/app/api/_lib/prisma.ts']){const hash=createHash('sha256').update(readFileSync(join(root,p))).digest('hex');assert.equal(createHash('sha256').update(readFileSync(join(dir,p))).digest('hex'),hash);fingerprints.push({path:p,sha256:hash});}
  // A private dependency overlay pairs every @prisma/client import with the
  // generated schema client. No production singleton or source file is patched.
  mkdirSync(join(dir,'node_modules/@prisma'),{recursive:true});mkdirSync(join(dir,'node_modules/.prisma'),{recursive:true});
  for(const x of readdirSync(join(root,'node_modules'),{withFileTypes:true})){
   if(x.name==='@prisma'||x.name==='.prisma')continue;
   if(!x.isDirectory())continue;
   const target=join(dir,'node_modules',x.name);symlinkSync(join(root,'node_modules',x.name),target,'junction');links.push(target);
  }
  for(const x of readdirSync(join(root,'node_modules/@prisma'),{withFileTypes:true})){
   if(!x.isDirectory())continue;
   const target=join(dir,'node_modules/@prisma',x.name);
   if(x.name==='client'){cpSync(join(root,'node_modules/@prisma/client'),target,{recursive:true});continue;}
   symlinkSync(join(root,'node_modules/@prisma',x.name),target,'junction');links.push(target);
  }
  const generatedLink=join(dir,'node_modules/.prisma/client');symlinkSync(join(f.bundle,'client'),generatedLink,'junction');links.push(generatedLink);
  writeFileSync(join(dir,'package.json'),'{"private":true}\n');writeFileSync(join(dir,'next.config.mjs'),'export default {cacheComponents:true,devIndicators:false};\n');
  writeFileSync(join(dir,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2020',lib:['dom','esnext'],module:'esnext',moduleResolution:'bundler',jsx:'react-jsx',esModuleInterop:true,skipLibCheck:true},include:['src/**/*.ts']}));
  const dbUrl=new URL(f.upgrade.url);dbUrl.username='ips_app_runtime_v1';dbUrl.searchParams.set('connection_limit','5');
  assert.equal(dbUrl.hostname,'127.0.0.1');assert.equal(dbUrl.port,'54329');assert.equal(dbUrl.password,'');
  const port=await freePort(),base='http://127.0.0.1:'+port;
  const env={...Object.fromEntries(Object.entries(cleanEnv()).filter(([k])=>!/^(?:NEXT_PUBLIC_|NEXTAUTH_|NODE_OPTIONS$|NODE_ENV$|PORT$)/i.test(k))),NODE_ENV:'development',NEXT_TELEMETRY_DISABLED:'1',DATABASE_URL:dbUrl.toString(),DIRECT_URL:dbUrl.toString(),SUPABASE_URL:auth.origin,SUPABASE_PUBLISHABLE_KEY:'work-result-local-fixture',SUPABASE_SERVICE_ROLE_KEY:'',MAINTENANCE_NOTIFICATIONS_ENABLED:'true'};
  child=spawn(process.execPath,[join(root,'node_modules/next/dist/bin/next'),'dev',dir,'--webpack','-H','127.0.0.1','-p',String(port)],{cwd:dir,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  exited=new Promise(done=>child.once('exit',done));const logs=[];child.stdout.on('data',d=>logs.push(d.toString()));child.stderr.on('data',d=>logs.push(d.toString()));
  let ready=false;for(let n=0;n<180&&child.exitCode===null;n++){try{if((await fetch(base+'/api/maintenance/works',{signal:AbortSignal.timeout(4000)})).status===401){ready=true;break;}}catch{}await new Promise(done=>setTimeout(done,250));}
  if(!ready)throw Error('Owned Next startup failed: '+logs.join('').slice(-2000));
  async function api(path,{who=f.tech,method='GET',body,headers={},token}={}){
   const prefix = path.startsWith('/api/') ? '' : '/api/maintenance';
   const bearer=token===null?null:token??auth.token(who),response=await fetch(base+prefix+path,{method,headers:{...(bearer?{authorization:'Bearer '+bearer}:{}),...(body===undefined?{}:{'content-type':'application/json'}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(60000)});
   const raw=await response.text();let data;try{data=JSON.parse(raw);}catch{data=null;}
   validateResponse(path,method,response.status,data);
   assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal(response.headers.get('pragma'),'no-cache');
   assert.match(response.headers.get('vary'),/Authorization/i);assert.equal(response.headers.get('x-content-type-options'),'nosniff');
   report.requests.push({method,path:path.split('?')[0],status:response.status,schemaPass:true});return{status:response.status,json:data,headers:response.headers};
  }
  let inspection,work;
  const inspectionInput={assetId:String(own.id),observedAt:new Date().toISOString(),observation:'Synthetic HTTP',measurements:[{key:'voltage',value:12.5}],finding:'MAINTENANCE_NEEDED',requestKey:'http-inspection'};
  await check('Bearer required, protected cache headers and verified issuer claims',async()=>{
   const r=await api('/works',{token:null});assert.equal(r.status,401);assert.equal(r.headers.get('www-authenticate'),'Bearer');assert.match(r.headers.get('cache-control'),/private.*no-store/);assert.match(r.headers.get('vary'),/Authorization/i);
   const bad=await api('/works',{token:auth.token(f.tech,{iss:'http://wrong.invalid/auth/v1'})});assert.equal(bad.status,401);assert.equal(bad.json.error.code,'AUTH_INVALID_TOKEN');
  });
  await check('Inspection POST201, replay200, GET list/detail and conflicting retry409',async()=>{
   const r=await api('/inspections',{method:'POST',body:inspectionInput});assert.equal(r.status,201);inspection=r.json.data;
   assert.equal((await api('/inspections',{method:'POST',body:inspectionInput})).status,200);
   assert.equal((await api('/inspections',{method:'POST',body:{...inspectionInput,observation:'Changed'}})).status,409);
   assert.equal((await api('/inspections/'+inspection.id)).status,200);assert.equal((await api('/inspections?assetId='+own.id)).status,200);
  });
  await check('CONDITION Work create/list/detail and account isolation',async()=>{
   const r=await api('/works',{method:'POST',body:{inspectionId:inspection.id,dueDate:'2027-01-01',checklist,reason:'Synthetic',requestKey:'http-work'}});assert.equal(r.status,201);work=r.json.data;
   const detail=await api('/works/'+work.id);assert.equal(detail.status,200);assert.equal(detail.json.data.repairStatus,'UNKNOWN');
   assert.equal((await api('/works?assetId='+own.id)).json.pagination.total,1);
   assert.equal((await api('/works/'+foreign.work.id)).status,404);assert.equal((await api('/works',{who:admin})).status,403);
  });
  await check('Assignment permission, strict actor/body/ID/query validation',async()=>{
   const input={assignedTo:String(f.tech.id),expectedWorkVersion:work.version,reason:'Synthetic'};
   assert.equal((await api('/works/'+work.id+'/assignment',{method:'PATCH',body:input})).status,403);
   assert.equal((await api('/inspections',{method:'POST',body:{...inspectionInput,requestKey:'spoof',createdBy:String(f.other.id)}})).status,400);
   const invalidObservation=await api('/inspections',{method:'POST',body:{...inspectionInput,requestKey:'invalid-observation',observation:'Invalid\0text'}});
   assert.equal(invalidObservation.status,400);assert.equal(invalidObservation.json.error.code,'VALIDATION_ERROR');
   assert.equal((await api('/works?q=invalid%00text')).status,400);
   assert.equal((await api('/works/001')).status,400);assert.equal((await api('/works?page=1&page=2')).status,400);
   const r=await api('/works/'+work.id+'/assignment',{who:f.manager,method:'PATCH',body:input});assert.equal(r.status,200);work=r.json.data;
   const inbox=await api('/api/notifications');
   assert.equal(inbox.status,200);
   assert.equal(inbox.json.data.filter(notification=>notification.referenceId===work.id
    && notification.referenceType==='MAINTENANCE_WORK' && notification.eventType==='MAINTENANCE_WORK_ASSIGNED').length,1);
   assert.equal((await api('/api/notifications',{who:f.other})).json.pagination.total,0);
  });
  await check('Start/continue/PASSED remain fail closed using production dependency',async()=>{
   const start=await api('/works/'+work.id+'/start',{method:'POST',body:{expectedWorkVersion:work.version}});assert.equal(start.status,503);assert.equal(start.json.error.code,'REPAIR_STATUS_UNAVAILABLE');
   const next=await api('/works/'+continued.work.id+'/continue',{method:'POST',body:{expectedWorkVersion:continued.work.version,recheckEvidence:'Synthetic'}});assert.equal(next.status,503);assert.equal(next.json.error.code,'REPAIR_STATUS_UNAVAILABLE');
   const payload={expectedWorkVersion:history.data.work.version,performedAt:new Date().toISOString(),content:'Synthetic',items:[{key:'inspect',completed:true,measurement:2.5}],outcome:'PASSED',conditionAfter:'UNKNOWN'};
   const noKey=await api('/works/'+started.work.id+'/results',{method:'POST',body:payload});assert.equal(noKey.status,400);
   const passed=await api('/works/'+started.work.id+'/results',{method:'POST',headers:{'Idempotency-Key':'http-result'},body:payload});assert.equal(passed.status,503);assert.equal(passed.json.error.code,'REPAIR_STATUS_UNAVAILABLE');
   assert.equal(await f.owner.maintenanceResult.count({where:{workId:BigInt(started.work.id)}}),1);
  });
  await check('Repair finding persists with HTTP 201 and replays as HTTP 200 while Repair is unavailable',async()=>{
   const path='/works/'+continued.work.id+'/results';
   const body={expectedWorkVersion:continued.work.version,performedAt:new Date().toISOString(),outcome:'REPAIR_REQUIRED',defectDescription:'Synthetic damage'};
   const request={method:'POST',headers:{'Idempotency-Key':'http-repair'},body};
   const invalid=await api(path,{...request,body:{...body,defectDescription:'Invalid\0text'}});
   assert.equal(invalid.status,400);assert.equal(invalid.json.error.code,'VALIDATION_ERROR');
   const saved=await api(path,request);
   assert.equal(saved.status,201);
   assert.equal(saved.json.data.repairHandoffStatus,'UNAVAILABLE');
   assert.equal(saved.json.data.work.status,'IN_PROGRESS');
   assert.deepEqual(saved.json.data.items,[]);
   const replay=await api(path,request);
   assert.equal(replay.status,200);
   assert.equal(replay.json.data.id,saved.json.data.id);
   const inbox=await api('/api/notifications',{who:f.manager});
   assert.equal(inbox.json.data.filter(row=>row.eventType==='MAINTENANCE_RESULT_DEFECT_FOUND'&&row.referenceId===saved.json.data.id).length,1);
  });
  await check('Results history, manual cancel and explicit PERIODIC replacement routes',async()=>{
   const results=await api('/results?workId='+started.work.id);assert.equal(results.status,200);assert.equal(results.json.pagination.total,1);assert.equal(results.json.data[0].id,history.data.id);
   const cancel=await api('/works/'+work.id+'/cancel',{who:f.manager,method:'POST',body:{expectedWorkVersion:work.version,reason:'Synthetic'}});assert.equal(cancel.status,200);assert.equal(cancel.json.data.status,'CANCELLED');
   const input={cancelledWorkId:cancelled.id,expectedWorkVersion:cancelled.version,reason:'Synthetic',requestKey:'http-replacement'};
   const r=await api('/periods/'+periodic.work.periodId+'/replacement',{who:f.manager,method:'POST',body:input});assert.equal(r.status,201);assert.equal(r.json.data.periodId,String(periodic.work.periodId));
   const replay=await api('/periods/'+periodic.work.periodId+'/replacement-work',{who:f.manager,method:'POST',body:input});
   assert.equal(replay.status,200);assert.equal(replay.json.data.id,r.json.data.id);
  });
  await check('Existing Plan/Period/progress read APIs remain available on stage 15',async()=>{
   assert.equal((await api('/plans?assetId='+periodic.asset.id)).status,200);
   assert.equal((await api('/periods?planId='+periodic.plan.id)).status,200);
   assert.equal((await api('/progress?planId='+periodic.plan.id)).status,200);
  });
  await check('Read history, validation, replay conflict and stale assignment preserve state over actual HTTP',async()=>{
   assert.equal((await api('/results?assetId='+own.id)).status,200);
   assert.equal((await api('/inspections/'+inspection.id,{who:f.other})).status,404);
   assert.equal((await api('/works/'+work.id+'/assignment',{who:f.manager,method:'PATCH',body:{assignedTo:String(f.tech.id),expectedWorkVersion:'1',reason:'Stale'}})).status,409);
   assert.equal((await api('/works',{method:'POST',body:{inspectionId:inspection.id,dueDate:'2027-01-01',checklist,reason:'Changed',requestKey:'http-work'}})).status,409);
   for(const query of ['/works?limit=101','/works?assignedTo=01','/results','/inspections?from=2027-02-29','/works?from=2027-01-02&to=2027-01-01'])assert.equal((await api(query)).status,400);
   const bad=await fetch(base+'/api/maintenance/inspections',{method:'POST',headers:{authorization:'Bearer '+auth.token(f.tech),'content-type':'application/xml'},body:'<inspection />'});
   assert.equal(bad.status,415);validateResponse('/inspections','POST',415,await bad.json());
   const before=await f.owner.maintenanceWork.findUniqueOrThrow({where:{id:BigInt(work.id)}});assert.equal(before.status,'CANCELLED');assert.equal(String(before.lockVersion),String(BigInt(work.version)+1n));
  });
  await check('Work results, result detail and asset history honor filters, authorization and pagination', async () => {
    const nql = await f.user('NQL', ['maintenance.work.read'], 'LOCATION', { locationId: f.locationA.id });
    const list = await api('/works/' + started.work.id + '/results?source=CONDITION&outcome=FOLLOW_UP&limit=1');
    assert.equal(list.status, 200);
    assert.equal(list.json.pagination.total, 1);
    assert.equal(list.json.data[0].performedByName, f.tech.fullName);
    assert.equal(list.json.data[0].workCode, started.work.workCode);
    const result = await api('/results/' + history.data.id);
    assert.equal(result.status, 200);
    assert.equal(result.json.data.assetId, String(started.asset.id));
    assert.equal(result.json.data.periodCode, null);
    assert.equal((await api('/assets/' + started.asset.id + '/history')).json.pagination.total, 1);
    assert.equal((await api('/results/' + history.data.id, { who: nql })).status, 200);
    assert.equal((await api('/assets/' + own.id + '/history')).json.pagination.total, 0);
    assert.equal((await api('/assets/' + started.asset.id + '/history?assetId=' + own.id)).status, 400);
    assert.equal((await api('/works/' + started.work.id + '/results?page=1%0A')).status, 400);
    assert.equal((await api('/results/' + history.data.id, { who: f.other })).status, 404);
    assert.equal((await api('/works/' + started.work.id + '/results', { who: f.other })).status, 404);
    assert.equal((await api('/assets/' + started.asset.id + '/history', { who: admin })).status, 403);
  });
  await check('Shared-environment Work/Result collection runs 26 actual Newman requests without skips',async()=>{
   let newman;try{newman=require('newman');}catch{newman=require(join(dirname(process.execPath),'node_modules/newman'));}
   const target=await f.asset(),p=await f.periodic(),old=await f.service.cancelWork(f.manager.actor,p.work.id,{expectedWorkVersion:String(p.work.lockVersion),reason:'Newman fixture'});
   const vars={baseUrl:base,isolatedTestBaseUrl:base,autoLogin:'false',allowWriteTests:'true',databaseIsolatedConfirmed:'true',testTarget:'isolated-test',
    assetId:String(target.id),accessToken:auth.token(f.tech),nvqltsToken:auth.token(f.manager),adminToken:auth.token(admin),wrAssigneeId:String(f.tech.id),
    wrExecutionWorkId:started.work.id,wrExecutionWorkVersion:history.data.work.version,wrReplacementPeriodId:String(p.work.periodId),wrCancelledWorkId:old.id,wrCancelledWorkVersion:old.version};
   const template=JSON.parse(readFileSync(join(root,'postman/IPS-Shared.template.json'),'utf8')),collection=JSON.parse(readFileSync(join(root,'postman/Maintenance-Work-Result-API.postman_collection.json'),'utf8'));
   const environment={...template,values:template.values.map(x=>({...x,value:vars[x.key]??x.value}))};
   const summary=await new Promise((resolve,reject)=>newman.run({collection,environment,reporters:[],silent:true,timeoutRequest:60000,timeoutScript:10000},(e,s)=>e?reject(e):resolve(s)));
   // Persist only status/schema/assertion counts, never tokens, headers or environments.
   report.newman={requests:summary.run.stats.requests.total,assertions:summary.run.stats.assertions.total,failures:summary.run.failures.map(x=>({test:x.error?.test??null,message:x.error?.message??'Unknown failure'})),executions:[]};
   for(const execution of summary.run.executions){assert.ok(execution.response,'Skipped request: '+execution.item.name);
    const relative=execution.request.url.toString().slice((base+'/api/maintenance').length),status=execution.response.code;
    validateResponse(relative,execution.request.method,status,JSON.parse(execution.response.stream.toString()));
    report.newman.executions.push({name:execution.item.name,status,schemaPass:true});
   }
   assert.equal(summary.run.executions.length,26);assert.equal(report.newman.requests,26);assert.equal(summary.run.failures.length,0,JSON.stringify(report.newman.failures));
  });
  report.sourceFingerprints=fingerprints;report.httpBase=base;report.mutations='Disposable local DB only; services seeded positive execution using test CLEAR before HTTP; HTTP never substitutes repair status.';
 }finally{
  if(report.checks.some(v=>v.status==='FAIL')){const p=join(f.h.base,'postgres.log');if(existsSync(p))report.nativeSqlDiagnostics=readFileSync(p,'utf8').split(/\r?\n/).filter(s=>/ERROR:|STATEMENT:/.test(s)).slice(-24);}
  if(child&&child.exitCode===null){spawnSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});await exited;}
  if(auth)await auth.close();report.databaseCleanup=await f.close();
  if(dir){if(dirname(realpathSync(dir))!==realpathSync(join(root,'archive'))||!basename(dir).startsWith('maintenance-work-result-http-'))throw Error('Unowned HTTP cleanup');
   for(const link of links.reverse()){if(!link.startsWith(join(dir,'node_modules')+'\\'))throw Error('Unowned dependency link');unlinkSync(link);}
   rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});}
  report.ownedHttpProcessStarted=Boolean(child);report.ownedHttpProcessStopped=child?child.exitCode!==null:null;report.ownedAppRemoved=dir?!existsSync(dir):true;report.userProcessesStopped=false;save();
 }
});
