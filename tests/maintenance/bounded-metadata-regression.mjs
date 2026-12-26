// Owned snapshot controller; unchanged historical suites never write root evidence.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, symlinkSync, unlinkSync, rmSync, realpathSync, existsSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
const root=realpathSync('.'),base='docs/reports/evidence/MAINTENANCE-STEP-05.4-CONTINUATION',dir=mkdtempSync(join(root,'archive/maintenance-step054-'));
const links=[],runs=[];const typesOnly=process.argv.includes('--types'),patch=process.argv.includes('--patch')||typesOnly;let failed=false;
const cleanEnv=()=>({...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(?:PG|DATABASE_URL$|DIRECT_URL$|MAINTENANCE_|NOTIFICATION_TEST_|ASSET_QR_|SUPABASE_)/i.test(k))),CHECKPOINT_DISABLE:'1',PRISMA_HIDE_UPDATE_MESSAGE:'1'});
function copy(p){mkdirSync(dirname(join(dir,p)),{recursive:true});cpSync(join(root,p),join(dir,p),{recursive:true});}
function run(name,args,timeout=240000){
  const r=spawnSync(process.execPath,args,{cwd:dir,env:cleanEnv(),encoding:'utf8',windowsHide:true,timeout,maxBuffer:16*1024*1024});
  const tap=r.stdout??'',metric=k=>Number(tap.match(new RegExp('^# '+k+' (\\d+)$','m'))?.[1]??0),parents=metric('tests')>0?Math.max(0,[...tap.matchAll(/^\s*1\.\.\d+\s*$/gm)].length-1):0;
  const row={name,command:'node '+args.join(' '),exit:r.status,entries:metric('tests'),leaves:metric('tests')-parents,parents,fail:metric('fail'),skip:metric('skipped'),cancelled:metric('cancelled'),stdout:tap,stderr:r.stderr,error:r.error?.message??null};runs.push(row);if(r.status||r.status===null||row.skip||row.cancelled)failed=true;console.log(JSON.stringify({name,exit:r.status,leaves:row.leaves,parents,fail:row.fail,skip:row.skip}));return row;
}
try{
  for(const p of ['src','tests','prisma','scripts','docs/security','package.json','package-lock.json','tsconfig.json','next-env.d.ts'])copy(p);
  for(const p of ['.next/dev/types/routes.d.ts','.next/types/routes.d.ts','.next/dev/types/root-params.d.ts','.next/types/root-params.d.ts'])if(existsSync(join(root,p)))copy(p);
  for(const suffix of ['03','04','05.2','05.2.1','05.3','05.4','05.4-CONTINUATION'])mkdirSync(join(dir,'docs/reports/evidence/MAINTENANCE-STEP-'+suffix),{recursive:true});
  for(const p of ['docs/reports/evidence/MAINTENANCE-STEP-05/gate-results.json','docs/reports/evidence/MAINTENANCE-STEP-05.3/preservation-before.json','docs/reports/evidence/SPRINT-5-QR-AUTHORIZATION/permission-contract-before.json','docs/api/openapi.yaml','postman/Asset-QR-Sprint5-API.postman_collection.json','postman/Backend-Authorization.postman_collection.json','postman/IPS-Shared.template.json','postman/auth-profiles.json'])copy(p);
  symlinkSync(join(root,'node_modules'),join(dir,'node_modules'),'junction');links.push(join(dir,'node_modules'));
  mkdirSync(join(dir,'archive'),{recursive:true});
  if(!patch){mkdirSync(join(dir,'archive/qr-postgres'),{recursive:true});const link=join(dir,'archive/qr-postgres/pgsql');symlinkSync(join(root,'archive/qr-postgres/pgsql'),link,'junction');links.push(link);}
  if(patch){
    if(!typesOnly){
    run('Original reproduction preserved',['--test','tests/maintenance/bounded-metadata.unit.test.mjs']);
    run('New bounded engine fixed/generated',['--test','tests/maintenance/bounded-engine-contract.test.mjs','tests/maintenance/bounded-engine-contract.generated.test.mjs']);
    run('Legacy STEP03/05.2/05.2.1 and STEP04 unit',['--test','--test-concurrency=1','tests/maintenance/calendar.test.mjs','tests/maintenance/revision.test.mjs','tests/maintenance/generated.test.mjs','tests/maintenance/range-engine.test.mjs','tests/maintenance/range-engine.generated.test.mjs','tests/maintenance/range-engine.performance.test.mjs','tests/maintenance/global-end.design.test.mjs','tests/maintenance/plan-core.unit.test.mjs']);
    }
    const child=`import {generateClient,removeOwned} from './tests/maintenance/resume-foundation.fixture.mjs';import {readFileSync,writeFileSync} from 'node:fs';import {join} from 'node:path';import {spawnSync} from 'node:child_process';const g=generateClient();try{const p=join(g.directory,'tsconfig.json'),c={extends:join(process.cwd(),'tsconfig.json'),compilerOptions:{incremental:false,plugins:[],paths:{'@/*':[join(process.cwd(),'src/*')],'@prisma/client':[join(g.directory,'client/index.d.ts')]}},include:[join(process.cwd(),'src/**/*.ts'),join(process.cwd(),'src/**/*.tsx'),join(process.cwd(),'next-env.d.ts'),join(process.cwd(),'tests/maintenance/range-engine.types.test.ts'),join(process.cwd(),'tests/maintenance/bounded-engine-contract.types.test.ts')]};writeFileSync(p,JSON.stringify(c));const r=spawnSync(process.execPath,['node_modules/typescript/bin/tsc','-p',p],{encoding:'utf8',windowsHide:true});console.log(JSON.stringify({config:c,exit:r.status,stdout:r.stdout,stderr:r.stderr,prisma:JSON.parse(readFileSync('docs/reports/evidence/MAINTENANCE-STEP-05.3/prisma-checks.json'))}));process.exitCode=r.status;}finally{g.close();removeOwned(g.directory,'maintenance-step053-prisma-');}`;
    run('Full-src stage12 generated client and old/new type guards',['--input-type=module','-e',child]);
    const p=join(dir,base,'patch-generated-results.json');if(existsSync(p))cpSync(p,join(root,base,'patch-generated-results.json'));
  }else if(process.argv.includes('--regression')){
    run('Historical stage11 regression controller',['tests/maintenance/resume-foundation-regression.mjs'],900000);
    const historical=join(dir,'docs/reports/evidence/MAINTENANCE-STEP-05.3/regression.json');if(existsSync(historical)){const nested=JSON.parse(readFileSync(historical,'utf8'));runs.push(...nested.runs.map(x=>({...x,name:'Historical / '+x.name,stdout:x.tap})));}
    run('Stage12 safety/source',['--test','tests/maintenance/resume-foundation.safety.test.mjs']);
    run('Stage12 native foundation',['tests/maintenance/resume-foundation-regression.mjs','--native'],900000);
  }else if(process.argv.includes('--generated')){
    const row=run('1000 native implementation contexts',['--test','tests/maintenance/bounded-metadata.generated.test.mjs'],900000);
    writeFileSync(join(root,base,'generated-tests.tap'),row.stdout);
    const file=join(dir,base,'generated-results.json');if(existsSync(file))cpSync(file,join(root,base,'generated-results.json'));
  }else if(process.argv.includes('--native')){
    const row=run('Stage12 bounded metadata native',['--test','tests/maintenance/bounded-metadata.postgres.test.mjs'],900000);
    writeFileSync(join(root,base,'native-tests.tap'),row.stdout);
    for(const name of ['native-runtime-preflight.json','query-contracts.json','checkpoint-verification.json','performance.json','concurrency.json','read-only-preservation.json','inherited-rank.json','generated-results.json']){const file=join(dir,base,name);if(existsSync(file))cpSync(file,join(root,base,name));}
    const cleanup=join(dir,'docs/reports/evidence/MAINTENANCE-STEP-05.3/cleanup.json');if(existsSync(cleanup)){const c=JSON.parse(readFileSync(cleanup,'utf8'));c.generatedClientPendingParentCleanup=null;c.temporaryArtifactsRemoved=true;c.parentCleanupAfterEngineExit=true;writeFileSync(join(root,base,'cleanup.json'),JSON.stringify(c,null,2)+'\n');}
  }else throw Error('Choose --patch, --types, --native or --generated');
}finally{
  for(const link of links.reverse())unlinkSync(link);
  if(dirname(resolve(dir))!==resolve(root,'archive')||!basename(dir).startsWith('maintenance-step054-'))throw Error('Unowned snapshot cleanup');
  rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  const cleanupFile=join(root,base,'cleanup.json');if(existsSync(cleanupFile)){const c=JSON.parse(readFileSync(cleanupFile,'utf8'));c.parentSnapshotRemoved=!existsSync(dir);writeFileSync(cleanupFile,JSON.stringify(c,null,2)+'\n');}
  const previous=typesOnly?JSON.parse(readFileSync(join(root,base,'source-checks.json'),'utf8')):{};
  const prior=!patch&&existsSync(join(root,base,'regression.json'))?JSON.parse(readFileSync(join(root,base,'regression.json'),'utf8')):null;
  const result=typesOnly?{...previous,implementationTypecheck:runs,snapshotRemoved:!existsSync(dir)}:{phase:patch?'PATCH_GATE':'IMPLEMENTATION',runs:prior?[...prior.runs.filter(x=>!runs.some(y=>y.name===x.name)),...runs]:runs,snapshotRemoved:!existsSync(dir),historicalEvidenceWritten:false};
  writeFileSync(join(root,base,patch?'source-checks.json':'regression.json'),JSON.stringify(result,null,2)+'\n');
  if(patch&&!typesOnly)writeFileSync(join(root,base,'patch-tests.tap'),runs.filter(x=>x.command.includes('--test')).map(x=>`# ${x.name}\n${x.stdout}`).join('\n'));
}
process.exitCode=failed?1:0;
