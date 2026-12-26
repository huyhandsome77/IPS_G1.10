// All fixture-generated artifacts and temporary DBs live in this owned snapshot.
// Historical evidence and the workspace-generated Prisma client remain untouched.
import {cpSync,mkdirSync,mkdtempSync,realpathSync,readFileSync,writeFileSync,symlinkSync,unlinkSync,rmSync,existsSync,readdirSync} from 'node:fs';
import {join,resolve,dirname,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=realpathSync('.'),dir=mkdtempSync(join(root,'archive/maintenance-mvp02-'));
const out=join(root,'docs/reports/evidence/MAINTENANCE-MVP-02'),links=[];
const artifact=join(out,'verification.json'),prior=existsSync(artifact)?JSON.parse(readFileSync(artifact,'utf8')):null;
const report={at:new Date().toISOString(),node:process.version,attempts:[],previousAttempts:prior?[...(prior.previousAttempts??[]),{...prior,previousAttempts:undefined}]:[],sharedDatabaseAccess:false};
let failed=false,tap='';
const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(?:PG|DATABASE_URL$|DIRECT_URL$|MAINTENANCE_|SUPABASE_|ASSET_QR_|NOTIFICATION_)/i.test(k))),CHECKPOINT_DISABLE:'1',PRISMA_HIDE_UPDATE_MESSAGE:'1'};
function copy(p){mkdirSync(dirname(join(dir,p)),{recursive:true});cpSync(join(root,p),join(dir,p),{recursive:true});}
function run(name,args,timeout=240000){
  const r=spawnSync(process.execPath,args,{cwd:dir,env,encoding:'utf8',windowsHide:true,timeout,maxBuffer:8*1024*1024});
  const counts=Object.fromEntries(['tests','pass','fail','skipped','cancelled'].map(k=>[k,Number(r.stdout?.match(new RegExp('^# '+k+' (\\d+)$','m'))?.[1]??0)]));
  report.attempts.push({name,command:'node '+args.join(' '),exit:r.status,counts,stdout:r.stdout,stderr:r.stderr,error:r.error?.message??null});
  if(args.includes('--test'))tap+='\n# '+name+'\n'+r.stdout;
  if(r.status!==0||counts.skipped||counts.cancelled)failed=true;
  console.log(JSON.stringify({name,exit:r.status,...counts}));return r.status===0;
}
try{
  for(const p of ['src','prisma','scripts','tests','docs/security','package.json','package-lock.json','tsconfig.json','next-env.d.ts','eslint.config.mjs'])if(existsSync(join(root,p)))copy(p);
  report.sourceHashes=Object.fromEntries(['src/modules/maintenance/maintenance-scheduler.types.ts','src/modules/maintenance/maintenance-scheduler.service.ts','src/modules/maintenance/maintenance-plan.repository.ts','scripts/run-maintenance-scheduler.mjs','tests/maintenance/scheduler-mvp.unit.test.mjs','tests/maintenance/scheduler-mvp.postgres.test.mjs','tests/maintenance/scheduler-mvp-runner.mjs'].map(p=>[p,createHash('sha256').update(readFileSync(join(dir,p))).digest('hex')]));
  for(const p of ['docs/reports/evidence/MAINTENANCE-STEP-05.3/preservation-before.json','docs/reports/evidence/MAINTENANCE-STEP-05/gate-results.json'])copy(p);
  for(const step of ['02','03','04','05.2','05.2.1','05.3','05.4','05.4-CONTINUATION'])mkdirSync(join(dir,'docs/reports/evidence/MAINTENANCE-STEP-'+step),{recursive:true});
  mkdirSync(join(dir,'docs/reports/evidence/MAINTENANCE-MVP-02'),{recursive:true});
  for(const p of ['.next/dev/types/routes.d.ts','.next/dev/types/root-params.d.ts','.next/types/routes.d.ts','.next/types/root-params.d.ts'])if(existsSync(join(root,p)))copy(p);
  mkdirSync(join(dir,'archive/qr-postgres'),{recursive:true});
  for(const [target,link] of [[join(root,'node_modules'),join(dir,'node_modules')],[join(root,'archive/qr-postgres/pgsql'),join(dir,'archive/qr-postgres/pgsql')]]){symlinkSync(target,link,'junction');links.push(link);}
  for(const p of ['scripts/run-maintenance-scheduler.mjs','tests/maintenance/scheduler-mvp.unit.test.mjs','tests/maintenance/scheduler-mvp.postgres.test.mjs','tests/maintenance/scheduler-mvp-runner.mjs'])run('JavaScript syntax '+p,['--check',p]);
  if(!process.argv.includes('--checks-only')){
    run('Scheduler + plan core + lifecycle unit regression',['--test','--test-concurrency=1','tests/maintenance/scheduler-mvp.unit.test.mjs','tests/maintenance/plan-core.unit.test.mjs','tests/maintenance/lifecycle-mvp.unit.test.mjs']);
    run('Scheduler stage12 non-owner native matrix',['--test','--test-concurrency=1','tests/maintenance/scheduler-mvp.postgres.test.mjs'],540000);
    for(const [key,path] of [['native','MAINTENANCE-MVP-02/native.json'],['runtime','MAINTENANCE-STEP-05.4-CONTINUATION/native-runtime-preflight.json'],['cleanup','MAINTENANCE-STEP-05.3/cleanup.json']]){
      const p=join(dir,'docs/reports/evidence',path);report[key]=existsSync(p)?JSON.parse(readFileSync(p,'utf8')):null;
    }
  }
  if(!process.argv.includes('--checks-only')&&!process.argv.includes('--affected-only')){
    mkdirSync(join(dir,'docs/reports/evidence/MAINTENANCE-MVP-01'),{recursive:true});
    run('Unchanged lifecycle stage12 native regression',['--test','--test-concurrency=1','tests/maintenance/lifecycle-mvp.postgres.test.mjs'],300000);
    report.lifecycleCleanup=JSON.parse(readFileSync(join(dir,'docs/reports/evidence/MAINTENANCE-STEP-05.3/cleanup.json'),'utf8'));
  }
  // Generate a private stage12 client for all-src TypeScript verification.
  writeFileSync(join(dir,'check-types.mjs'),`import {generateClient,stringify} from './tests/maintenance/resume-foundation.fixture.mjs';import {readFileSync,writeFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import {join} from 'node:path';const g=generateClient();try{const c=JSON.parse(readFileSync('tsconfig.json','utf8'));c.compilerOptions.incremental=false;c.compilerOptions.paths['@prisma/client']=[join(g.directory,'client')];c.include=['src/**/*.ts','src/**/*.tsx','next-env.d.ts','.next/dev/types/**/*.ts','.next/types/**/*.ts'];writeFileSync('tsconfig.mvp.json',JSON.stringify(c));const r=spawnSync(process.execPath,['node_modules/typescript/bin/tsc','--noEmit','-p','tsconfig.mvp.json'],{encoding:'utf8',windowsHide:true});process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');process.exitCode=r.status??1;}finally{g.close();}`);
  run('All source typecheck with private stage12 Prisma client',['check-types.mjs']);
  const sources=['src/modules/maintenance/maintenance-scheduler.types.ts','src/modules/maintenance/maintenance-scheduler.service.ts','src/modules/maintenance/maintenance-plan.repository.ts','scripts/run-maintenance-scheduler.mjs'];
  run('Changed source ESLint',['node_modules/eslint/bin/eslint.js',...sources]);
  if(!process.argv.includes('--checks-only')&&!process.argv.includes('--affected-only')){
    // Unchanged historical stage11 fixture: reproduce its exact original schema
    // in this disposable snapshot, never loosen its migration-chain guards.
    writeFileSync(join(dir,'stage11.mjs'),`import {readFileSync,writeFileSync,rmSync} from 'node:fs';import {restoreStage11Schema,hash} from './tests/maintenance/resume-foundation.fixture.mjs';const b=JSON.parse(readFileSync('docs/reports/evidence/MAINTENANCE-STEP-05.3/preservation-before.json','utf8')),s=restoreStage11Schema(readFileSync('prisma/schema.prisma','utf8'));if(hash(s)!==b.files.find(x=>x.path==='prisma/schema.prisma').sha256)throw Error('Copied stage11 differs');writeFileSync('prisma/schema.prisma',s);rmSync('prisma/migrations/20261224080000_add_maintenance_resume_preparation',{recursive:true});`);
    if(run('Restore exact historical stage11 snapshot',['stage11.mjs']))run('Unchanged plan core native regression',['--test','--test-concurrency=1','tests/maintenance/plan-core.postgres.test.mjs'],300000);
    const p=join(dir,'docs/reports/evidence/MAINTENANCE-STEP-04/cleanup.json');report.historicalCoreCleanup=existsSync(p)?JSON.parse(readFileSync(p,'utf8')):null;
  }
}finally{
  for(const p of readdirSync(join(dir,'archive')))if(p.startsWith('maintenance-step02-')&&existsSync(join(dir,'archive',p,'data/postmaster.pid')))throw Error('Preserved snapshot: owned cluster still running');
  for(const p of links.reverse())unlinkSync(p);
  if(dirname(resolve(dir))!==resolve(root,'archive')||!basename(dir).startsWith('maintenance-mvp02-'))throw Error('Unsafe cleanup');
  rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});
  report.snapshotRemoved=!existsSync(dir);report.historicalEvidenceWritten=false;report.userProcessesStopped=false;
  report.generatedClientsRemovedWithSnapshot=report.snapshotRemoved;
  writeFileSync(artifact,JSON.stringify(report,null,2)+'\n');writeFileSync(join(out,'tests.tap'),tap);
}
process.exitCode=failed?1:0;
