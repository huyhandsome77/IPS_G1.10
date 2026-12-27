// Reuse existing compiler/Prisma; parent removes its generated DLL after workers exit.
import { mkdtempSync, readFileSync, writeFileSync, symlinkSync, unlinkSync, rmSync, realpathSync, readdirSync, mkdirSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { cleanEnv, root } from './work-result-foundation.fixture.mjs';
const require=createRequire(import.meta.url),directory=mkdtempSync(join(root,'archive/maintenance-work-result-03-'));
const evidence=resolve(root,process.argv[3]??'docs/reports/evidence/MAINTENANCE-WORK-RESULT-STEP-03');
if(dirname(evidence)!==join(root,'docs/reports/evidence')||!/^MAINTENANCE-WORK-RESULT-STEP-0[34][A-Za-z0-9-]*$/.test(basename(evidence)))throw Error('Owned evidence directory required');
mkdirSync(evidence,{recursive:true});
const run=process.argv[2]??'all';if(!['all','types','native','http'].includes(run))throw Error('Use all, types, native or http.');
let linked=false;const checks=[];
function command(name,args,env=cleanEnv(),cwd=directory){
  const r=spawnSync(process.execPath,args,{cwd,env,encoding:'utf8',windowsHide:true,timeout:600000,maxBuffer:20*1024*1024});
  checks.push({name,exit:r.status});writeFileSync(join(evidence,name+'.log'),(r.stdout??'')+(r.stderr??''));
  if(r.stdout)process.stdout.write(r.stdout);if(r.stderr)process.stderr.write(r.stderr);
  if(r.status!==0)throw Error(name+' failed');
}
try{
  symlinkSync(join(root,'node_modules'),join(directory,'node_modules'),'junction');linked=true;
  const schema=readFileSync(join(root,'prisma/schema.prisma'),'utf8');
  writeFileSync(join(directory,'package.json'),'{"private":true}\n');
  writeFileSync(join(directory,'schema.prisma'),schema.replace('provider = "prisma-client-js"','provider = "prisma-client-js"\n  output = "./client"'));
  writeFileSync(join(directory,'work-result-owned.json'),JSON.stringify({root,directory:realpathSync(directory),schemaSha256:createHash('sha256').update(schema).digest('hex')}));
  const prisma=require.resolve('prisma/build/index.js'),env={...cleanEnv(),DATABASE_URL:'postgresql://unused@127.0.0.1:1/unused'};
  command('prisma-validate',[prisma,'validate','--schema',join(directory,'schema.prisma')],env);
  command('prisma-generate',[prisma,'generate','--schema',join(directory,'schema.prisma')],env);
  const files=readdirSync(join(root,'src/modules/maintenance')).filter(n=>/^maintenance-(?:work[.-]|repair\.)/.test(n)).map(n=>join(root,'src/modules/maintenance',n));
  for(const route of ['inspections','inspections/[id]','works','works/[id]','works/[id]/assignment','works/[id]/cancel',
    'works/[id]/start','works/[id]/continue','works/[id]/results','periods/[id]/replacement-work','periods/[id]/replacement',
    'results','results/[id]','assets/[id]/history'])files.push(join(root,'src/app/api/maintenance',route,'route.ts'));
  writeFileSync(join(directory,'tsconfig.json'),JSON.stringify({extends:join(root,'tsconfig.json'),compilerOptions:{incremental:false,noEmit:true,
    baseUrl:root,paths:{'@/*':[join(root,'src/*')],'@prisma/client':[join(directory,'client')]}},include:files,exclude:[]},null,2));
  command('focused-typecheck',[require.resolve('typescript/bin/tsc'),'--project',join(directory,'tsconfig.json')]);
  if(run!=='types'){
    const tests=run==='native'?['work-result.service.test.mjs']:run==='http'?['work-result.http.test.mjs']:['work-result.service.test.mjs','work-result.http.test.mjs'];
    command('tests-'+run,['--test','--test-concurrency=1',...tests.map(n=>join(root,'tests/maintenance',n))],{
      ...cleanEnv(),MAINTENANCE_WORK_RESULT_TEST_BUNDLE:directory,MAINTENANCE_WORK_RESULT_EVIDENCE_DIR:evidence},root);
  }
}catch(e){console.error(e.message);process.exitCode=1;}
finally{
  if(dirname(realpathSync(directory))!==realpathSync(join(root,'archive'))||!basename(directory).startsWith('maintenance-work-result-03-'))throw Error('Unsafe generated cleanup');
  if(linked)unlinkSync(join(directory,'node_modules'));rmSync(directory,{recursive:true,force:true,maxRetries:30,retryDelay:100});
  writeFileSync(join(evidence,'runner-'+run+'.json'),JSON.stringify({checks,exit:process.exitCode??0,generatedBundleRemoved:true,rootGeneratedClientOverwritten:false,sharedConnections:false})+'\n');
}
