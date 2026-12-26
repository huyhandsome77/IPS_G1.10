// One owned source snapshot. Fixed-path historical fixtures never write original
// evidence; no .env, credentials, live server or shared database is inherited.
import {cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,realpathSync,symlinkSync,unlinkSync,rmSync,existsSync,readdirSync} from 'node:fs';
import {join,resolve,dirname,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=realpathSync('.'),dir=mkdtempSync(join(root,'archive/maintenance-mvp04-')),out=join(root,'docs/reports/evidence/MAINTENANCE-MVP-04'),links=[];
const artifact=join(out,'verification.json'),previous=existsSync(artifact)?JSON.parse(readFileSync(artifact,'utf8')):null;
const report={at:new Date().toISOString(),node:process.version,attempts:[],previousAttempts:previous?[...(previous.previousAttempts??[]),{...previous,previousAttempts:undefined}]:[],sharedDatabaseAccess:false};
const only=process.argv.includes('--integration-only'),releaseOnly=process.argv.includes('--release-only');let failed=false,tap='';
const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(?:PG|DATABASE_URL$|DIRECT_URL$|SUPABASE_|NEXT_PUBLIC_|MAINTENANCE_|ASSET_QR_|NOTIFICATION_|SPRINT|SECURITY_|TEST_|PRISMA_|NODE_OPTIONS$)/i.test(k))),CHECKPOINT_DISABLE:'1',PRISMA_HIDE_UPDATE_MESSAGE:'1',NEXT_TELEMETRY_DISABLED:'1'};
function copy(p){mkdirSync(dirname(join(dir,p)),{recursive:true});cpSync(join(root,p),join(dir,p),{recursive:true});}
function run(name,args,{timeout=240000,optional=false,extraEnv={}}={}){
 const r=spawnSync(process.execPath,args,{cwd:dir,env:{...env,...extraEnv},encoding:'utf8',windowsHide:true,timeout,maxBuffer:16*1024*1024});
 const output=r.stdout??'',counts=Object.fromEntries(['tests','pass','fail','skipped','cancelled'].map(k=>[k,Number(output.match(new RegExp('^# '+k+' (\\d+)$','m'))?.[1]??0)]));
 const parents=counts.tests?Math.max(0,[...output.matchAll(/^\s*1\.\.\d+\s*$/gm)].length-1):0;
 report.attempts.push({name,command:'node '+args.join(' '),exit:r.status,optional,counts,parents,leaves:counts.tests-parents,stdout:output,stderr:r.stderr??'',error:r.error?.message??null});
 if(args.includes('--test'))tap+='\n# '+name+'\n'+output;
 if(!optional&&(r.status!==0||counts.skipped||counts.cancelled))failed=true;
 console.log(JSON.stringify({name,exit:r.status,entries:counts.tests,leaves:counts.tests-parents,parents,fail:counts.fail,skip:counts.skipped}));return r.status===0;
}
function take(label,relative){const p=join(dir,relative);if(existsSync(p))report[label]=JSON.parse(readFileSync(p,'utf8'));}
function cleanupRecord(label){take(label,'docs/reports/evidence/MAINTENANCE-STEP-05.3/cleanup.json');}
try{
 for(const p of ['src','prisma','scripts','tests','docs/security','docs/api','public','package.json','package-lock.json','tsconfig.json','next-env.d.ts','next.config.ts','postcss.config.mjs','eslint.config.mjs'])if(existsSync(join(root,p)))copy(p);
 for(const p of ['Asset-QR-Sprint5-API.postman_collection.json','Backend-Authorization.postman_collection.json','IPS-Shared.template.json','auth-profiles.json'])copy('postman/'+p);
 for(const p of ['docs/reports/evidence/MAINTENANCE-STEP-05.3/preservation-before.json','docs/reports/evidence/MAINTENANCE-STEP-05/gate-results.json','docs/reports/evidence/SPRINT-5-QR-AUTHORIZATION/permission-contract-before.json'])copy(p);
 for(const s of ['02','03','04','05','05.1','05.2','05.2.1','05.3','05.4','05.4-CONTINUATION'])mkdirSync(join(dir,'docs/reports/evidence/MAINTENANCE-STEP-'+s),{recursive:true});
 for(const s of ['01','02','03','04'])mkdirSync(join(dir,'docs/reports/evidence/MAINTENANCE-MVP-'+s),{recursive:true});
 for(const p of ['.next/dev/types/routes.d.ts','.next/dev/types/root-params.d.ts','.next/types/routes.d.ts','.next/types/root-params.d.ts'])if(existsSync(join(root,p)))copy(p);
 mkdirSync(join(dir,'archive/qr-postgres'),{recursive:true});
 for(const [target,link]of [[join(root,'node_modules'),join(dir,'node_modules')],[join(root,'archive/qr-postgres/pgsql'),join(dir,'archive/qr-postgres/pgsql')]]){symlinkSync(target,link,'junction');links.push(link);}
 const hash=b=>createHash('sha256').update(b).digest('hex'),sourcePaths=[];
 function sourceFiles(p){for(const x of readdirSync(join(dir,p),{withFileTypes:true})){const file=p+'/'+x.name;if(x.isDirectory())sourceFiles(file);else if(/\.(?:ts|mjs)$/.test(file))sourcePaths.push(file);}}
 sourceFiles('src/modules/maintenance');sourceFiles('src/app/api/maintenance');
 sourcePaths.push('tests/maintenance/maintenance-mvp.integration.test.mjs','tests/maintenance/maintenance-mvp.integration-runner.mjs');
 report.sourceHashes=Object.fromEntries(sourcePaths.map(p=>[p,hash(readFileSync(join(dir,p)))]));
 for(const file of ['tests/maintenance/maintenance-mvp.integration.test.mjs','tests/maintenance/maintenance-mvp.integration-runner.mjs'])run('Syntax '+file,['--check',file]);
 if(!releaseOnly){
  run('MVP04 cross-component HTTP/Scheduler scenarios A-E and fault boundaries',['--test','--test-concurrency=1','tests/maintenance/maintenance-mvp.integration.test.mjs'],{timeout:720000});
  take('integration','docs/reports/evidence/MAINTENANCE-MVP-04/integration.json');take('integrationRuntime','docs/reports/evidence/MAINTENANCE-STEP-05.4-CONTINUATION/native-runtime-preflight.json');
  cleanupRecord('integrationCleanup');take('integrationHttpCleanup','docs/reports/evidence/MAINTENANCE-MVP-03/http-cleanup.json');
 }
 if(!only){
  run('Maintenance fixed calendar/revision/range/checkpoint and service/controller units',['--test','--test-concurrency=1',
   'tests/maintenance/calendar.test.mjs','tests/maintenance/revision.test.mjs','tests/maintenance/range-engine.test.mjs','tests/maintenance/bounded-engine-contract.test.mjs',
   'tests/maintenance/bounded-checkpoint.test.mjs','tests/maintenance/bounded-metadata.unit.test.mjs','tests/maintenance/plan-core.unit.test.mjs',
   'tests/maintenance/lifecycle-mvp.unit.test.mjs','tests/maintenance/scheduler-mvp.unit.test.mjs','tests/maintenance/api-mvp.unit.test.mjs']);
  run('Stage12 pinned source/chain/profile safety and permission ceilings',['--test','--test-concurrency=1','tests/maintenance/resume-foundation.safety.test.mjs','tests/maintenance/permissions.test.mjs']);
  run('Stage12 bounded metadata / End certificate native regression',['--test','tests/maintenance/bounded-metadata.postgres.test.mjs'],{timeout:720000});cleanupRecord('metadataCleanup');
  run('Stage12 Lifecycle native races/faults/150-retained/365-day regression',['--test','tests/maintenance/lifecycle-mvp.postgres.test.mjs'],{timeout:420000});cleanupRecord('lifecycleCleanup');
  run('Stage12 Scheduler native/CLI/budget/continuation regression',['--test','tests/maintenance/scheduler-mvp.postgres.test.mjs'],{timeout:600000});cleanupRecord('schedulerCleanup');
  run('Stage12 actual REST API/query/scope/budget HTTP regression',['--test','tests/maintenance/api-mvp.postgres.test.mjs'],{timeout:720000});cleanupRecord('apiCleanup');take('apiHttpCleanup','docs/reports/evidence/MAINTENANCE-MVP-03/http-cleanup.json');
  run('Related Auth/RBAC/Asset read-write/QR/Notification selected unit regression',['--test','--test-concurrency=1',
   'tests/allocation/auth-rbac.test.mjs','tests/allocation/backend-authorization.test.mjs','tests/allocation/location-scope.test.mjs',
   'tests/asset-qr/qr.unit.test.mjs','tests/asset-qr/authorization.unit.test.mjs','tests/asset-qr/contracts.test.mjs',
   'tests/notifications/core.unit.test.mjs','tests/notifications/api.unit.test.mjs','tests/notifications/movement-core.unit.test.mjs',
   'tests/notifications/allocation-hooks.unit.test.mjs','tests/notifications/movement-hooks.unit.test.mjs','tests/notifications/prisma-errors.test.mjs']);
  // Pinned stage12 schema and private client; no root prisma generate/postinstall.
  writeFileSync(join(dir,'source-checks.mjs'),`import {generateClient} from './tests/maintenance/resume-foundation.fixture.mjs';import {readFileSync,writeFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import {join} from 'node:path';const g=generateClient();try{const c=JSON.parse(readFileSync('tsconfig.json','utf8'));c.compilerOptions.incremental=false;c.compilerOptions.paths['@prisma/client']=[join(g.directory,'client')];c.include=['src/**/*.ts','src/**/*.tsx','next-env.d.ts','.next/dev/types/**/*.ts','.next/types/**/*.ts'];writeFileSync('tsconfig.mvp.json',JSON.stringify(c));const r=spawnSync(process.execPath,['node_modules/typescript/bin/tsc','--noEmit','-p','tsconfig.mvp.json'],{encoding:'utf8',windowsHide:true});process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');process.exitCode=r.status??1;}finally{g.close();}`);
  run('Full-src generated stage12 Prisma typecheck',['source-checks.mjs']);
  run('ESLint all Maintenance source/routes',['node_modules/eslint/bin/eslint.js','src/modules/maintenance','src/app/api/maintenance']);
  // Build the actual copied workspace, without loading any environment file or
  // invoking package build's root-client generator. Build failures are reported
  // separately and never repaired by changing unrelated Frontend/configuration.
  writeFileSync(join(dir,'build-check.mjs'),`import {generateClient} from './tests/maintenance/resume-foundation.fixture.mjs';import {readFileSync,writeFileSync} from 'node:fs';import {spawnSync} from 'node:child_process';import {join} from 'node:path';const g=generateClient();try{const p=JSON.parse(readFileSync('tsconfig.json','utf8'));p.compilerOptions.incremental=false;p.compilerOptions.paths['@prisma/client']=[join(g.directory,'client')];writeFileSync('tsconfig.json',JSON.stringify(p));const r=spawnSync(process.execPath,['node_modules/next/dist/bin/next','build','--webpack'],{env:{...process.env,NODE_ENV:'production',DATABASE_URL:'postgresql://ips_app_runtime_v1@127.0.0.1:1/build_no_database?connect_timeout=1',DIRECT_URL:'postgresql://ips_app_runtime_v1@127.0.0.1:1/build_no_database?connect_timeout=1',SUPABASE_URL:'http://127.0.0.1:1',SUPABASE_PUBLISHABLE_KEY:'local-build-fixture'},encoding:'utf8',windowsHide:true,timeout:240000,maxBuffer:8*1024*1024});process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');process.exitCode=r.status??1;}finally{g.close();}`);
  run('Owned full-workspace Next production build',['build-check.mjs'],{timeout:300000,optional:true});
  // Historical suites retain exact stage11 guards. Adapt only this copied
  // workspace, restore pinned manifests after the capture-oriented DB test.
  writeFileSync(join(dir,'stage11.mjs'),`import {readFileSync,writeFileSync,rmSync} from 'node:fs';import {restoreStage11Schema,hash} from './tests/maintenance/resume-foundation.fixture.mjs';const b=JSON.parse(readFileSync('docs/reports/evidence/MAINTENANCE-STEP-05.3/preservation-before.json','utf8')),s=restoreStage11Schema(readFileSync('prisma/schema.prisma','utf8'));if(hash(s)!==b.files.find(x=>x.path==='prisma/schema.prisma').sha256)throw Error('Stage11 bytes differ');writeFileSync('prisma/schema.prisma',s);rmSync('prisma/migrations/20261224080000_add_maintenance_resume_preparation',{recursive:true});`);
  if(run('Restore exact approved stage11 snapshot',['stage11.mjs'])){
   const pinned=readFileSync(join(dir,'prisma/maintenance-catalog-manifest-v1.json'));
   run('Historical stage11 database foundation fresh/upgrade/ACL/RLS',['--test','tests/maintenance/database.test.mjs'],{timeout:420000});
   report.historicalManifestCaptureChanged=hash(pinned)!==hash(readFileSync(join(dir,'prisma/maintenance-catalog-manifest-v1.json')));
   writeFileSync(join(dir,'prisma/maintenance-catalog-manifest-v1.json'),pinned);
   run('Historical stage11 deployment safety and Core native concurrency',['--test','--test-concurrency=1','tests/maintenance/safety.test.mjs','tests/maintenance/plan-core.postgres.test.mjs'],{timeout:420000});
   take('historicalDatabaseCleanup','docs/reports/evidence/MAINTENANCE-STEP-02/cleanup.json');take('historicalCoreCleanup','docs/reports/evidence/MAINTENANCE-STEP-04/cleanup.json');
  }
 }
}finally{
 for(const x of readdirSync(join(dir,'archive')))if(x.startsWith('maintenance-step02-')&&existsSync(join(dir,'archive',x,'data/postmaster.pid')))throw Error('Preserved owned snapshot: a test cluster is still running');
 for(const link of links.reverse())unlinkSync(link);
 if(dirname(resolve(dir))!==resolve(root,'archive')||!basename(dir).startsWith('maintenance-mvp04-'))throw Error('Unsafe snapshot cleanup');
 rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});
 report.snapshotRemoved=!existsSync(dir);report.generatedClientsRemovedWithSnapshot=report.snapshotRemoved;report.historicalEvidenceWritten=false;report.userProcessesStopped=false;
 writeFileSync(artifact,JSON.stringify(report,null,2)+'\n');writeFileSync(join(out,'tests.tap'),tap);
}
process.exitCode=failed?1:0;
