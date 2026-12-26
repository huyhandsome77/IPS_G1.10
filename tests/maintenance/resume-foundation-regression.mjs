// Test-only controller: historical suites write only inside an owned stage11 snapshot.
import { cpSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, unlinkSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { root, evidence, ownTemporary, removeOwned, restoreStage11Schema, cleanEnv } from './resume-foundation.fixture.mjs';
if(process.argv.includes('--native')){
  const file=join(evidence,'native-tests.tap');writeFileSync(file,'');
  const {appendFileSync}=await import('node:fs');
  const child=spawn(process.execPath,['--test','tests/maintenance/resume-foundation.postgres.test.mjs'],{cwd:root,env:cleanEnv(),windowsHide:true});
  child.stdout.on('data',x=>{appendFileSync(file,x);process.stdout.write(x);});child.stderr.on('data',x=>process.stderr.write(x));
  const exit=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',resolve);});
  const p=join(evidence,'cleanup.json'),cleanup=JSON.parse(readFileSync(p,'utf8'));
  if(cleanup.generatedClientPendingParentCleanup){removeOwned(cleanup.generatedClientPendingParentCleanup,'maintenance-step053-prisma-');cleanup.generatedClientPendingParentCleanup=null;cleanup.temporaryArtifactsRemoved=true;cleanup.parentCleanupAfterEngineExit=true;writeFileSync(p,JSON.stringify(cleanup,null,2)+'\n');}
  process.exit(exit??1);
}
const directory=ownTemporary('maintenance-step053-regression-'),linked=[],runs=[],artifacts={};let failed=false;
const copy=p=>{mkdirSync(dirname(join(directory,p)),{recursive:true});cpSync(join(root,p),join(directory,p),{recursive:true});};
function run(name,files,timeout=240000){
  const args=['--test','--test-concurrency=1',...files],r=spawnSync(process.execPath,args,{cwd:directory,env:cleanEnv(),encoding:'utf8',timeout,windowsHide:true,maxBuffer:12*1024*1024});
  const tap=r.stdout??'',metric=k=>Number(tap.match(new RegExp('^# '+k+' (\\d+)$','m'))?.[1]??0),parents=Math.max(0,[...tap.matchAll(/^\s*1\.\.\d+\s*$/gm)].length-1);
  const entry={name,command:'node '+args.join(' '),exit:r.status,entries:metric('tests'),parents,leaves:metric('tests')-parents,pass:metric('pass'),fail:metric('fail'),skip:metric('skipped'),cancelled:metric('cancelled'),tap,stderr:r.stderr,error:r.error?.message??null};runs.push(entry);
  if(r.status!==0||entry.skip||entry.cancelled)failed=true;
  console.log(JSON.stringify({name,exit:r.status,leaves:entry.leaves,parents,fail:entry.fail,skip:entry.skip}));
}
try{
  for(const p of ['src','prisma','scripts','tests','docs/security','package.json','package-lock.json','tsconfig.json','next-env.d.ts'])copy(p);
  removeOwned(join(directory,'prisma/migrations/20261224080000_add_maintenance_resume_preparation'),'20261224080000_add_maintenance_resume_preparation',join(directory,'prisma/migrations'));
  writeFileSync(join(directory,'prisma/schema.prisma'),restoreStage11Schema(readFileSync(join(root,'prisma/schema.prisma'),'utf8')));
  for(const suffix of ['02','03','04','05.1','05.2','05.2.1'])mkdirSync(join(directory,'docs/reports/evidence/MAINTENANCE-STEP-'+suffix),{recursive:true});
  for(const p of ['docs/reports/evidence/MAINTENANCE-STEP-05/gate-results.json','docs/reports/evidence/SPRINT-5-QR-AUTHORIZATION/permission-contract-before.json','docs/api/openapi.yaml'])copy(p);
  for(const p of ['Asset-QR-Sprint5-API.postman_collection.json','Backend-Authorization.postman_collection.json','IPS-Shared.template.json','auth-profiles.json'])copy('postman/'+p);
  mkdirSync(join(directory,'archive/qr-postgres'),{recursive:true});
  for(const [target,link]of [[join(root,'node_modules'),join(directory,'node_modules')],[join(root,'archive/qr-postgres/pgsql'),join(directory,'archive/qr-postgres/pgsql')]]){symlinkSync(target,link,'junction');linked.push(link);}
  run('STEP02 stage11 native foundation',['tests/maintenance/database.test.mjs']);
  run('STEP02 permission/safety/schema',['tests/maintenance/permissions.test.mjs','tests/maintenance/safety.test.mjs','tests/notifications/schema.test.mjs']);
  run('STEP03 fixed/generated/performance/timezones',['tests/maintenance/calendar.test.mjs','tests/maintenance/revision.test.mjs','tests/maintenance/generated.test.mjs']);
  run('STEP04 core unit',['tests/maintenance/plan-core.unit.test.mjs']);
  run('STEP04 stage11 non-owner core native',['tests/maintenance/plan-core.postgres.test.mjs']);
  run('STEP05.2 range fixed/generated/performance and STEP05.2.1 design',['tests/maintenance/range-engine.test.mjs','tests/maintenance/range-engine.generated.test.mjs','tests/maintenance/range-engine.performance.test.mjs','tests/maintenance/global-end.design.test.mjs']);
  run('Related Auth/Authorization/Asset QR/Notification',['tests/allocation/auth-rbac.test.mjs','tests/allocation/backend-authorization.test.mjs','tests/allocation/location-scope.test.mjs',
    'tests/asset-qr/qr.unit.test.mjs','tests/asset-qr/authorization.unit.test.mjs','tests/asset-qr/contracts.test.mjs',
    'tests/notifications/core.unit.test.mjs','tests/notifications/api.unit.test.mjs','tests/notifications/movement-core.unit.test.mjs',
    'tests/notifications/allocation-hooks.unit.test.mjs','tests/notifications/movement-hooks.unit.test.mjs','tests/notifications/prisma-errors.test.mjs']);
  for(const suffix of ['02','03','04','05.2'])for(const file of ['cleanup.json','runtime-preflight.json','performance.json','regression.json']){
    const p=join(directory,'docs/reports/evidence/MAINTENANCE-STEP-'+suffix,file);if(existsSync(p))artifacts[suffix+'/'+file]=JSON.parse(readFileSync(p,'utf8'));
  }
}finally{
  for(const link of linked.reverse())unlinkSync(link);
  removeOwned(directory,'maintenance-step053-regression-');
  writeFileSync(join(evidence,'regression.json'),JSON.stringify({runs,artifacts,historicalEvidenceOverwritten:false,snapshotRemoved:!existsSync(directory)},null,2)+'\n');
}
process.exitCode=failed?1:0;
