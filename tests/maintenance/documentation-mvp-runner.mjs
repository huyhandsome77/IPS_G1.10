// Fixed MVP05 documentation checks on one disposable source snapshot. Reuse
// actual stage12 HTTP fixture; never let its fixed paths overwrite old evidence.
import {cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,realpathSync,symlinkSync,unlinkSync,rmSync,existsSync,readdirSync} from 'node:fs';
import {join,resolve,dirname,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
const root=realpathSync('.'),dir=mkdtempSync(join(root,'archive/maintenance-mvp05-')),out=join(root,'docs/reports/evidence/MAINTENANCE-MVP-05'),links=[];
const artifact=join(out,'verification.json'),previous=existsSync(artifact)?JSON.parse(readFileSync(artifact,'utf8')):null;
const report={at:new Date().toISOString(),node:process.version,attempts:[],previousAttempts:previous?[...(previous.previousAttempts??[]),{...previous,previousAttempts:undefined}]:[],sharedDatabaseAccess:false};let failed=false,tap='';
const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(?:PG|DATABASE_URL$|DIRECT_URL$|SUPABASE_|NEXT_PUBLIC_|MAINTENANCE_|ASSET_QR_|NOTIFICATION_|PRISMA_|NODE_OPTIONS$)/i.test(k))),CHECKPOINT_DISABLE:'1',PRISMA_HIDE_UPDATE_MESSAGE:'1',NEXT_TELEMETRY_DISABLED:'1'};
function copy(p){mkdirSync(dirname(join(dir,p)),{recursive:true});cpSync(join(root,p),join(dir,p),{recursive:true});}
function run(name,args,extraEnv={}){const r=spawnSync(process.execPath,args,{cwd:dir,env:{...env,...extraEnv},encoding:'utf8',windowsHide:true,timeout:720000,maxBuffer:8*1024*1024});const stdout=r.stdout??'';
 const counts=Object.fromEntries(['tests','pass','fail','skipped','cancelled'].map(k=>[k,Number(stdout.match(new RegExp('^# '+k+' (\\d+)$','m'))?.[1]??0)]));
 report.attempts.push({name,command:'node '+args.join(' '),exit:r.status,counts,stdout,stderr:r.stderr??'',error:r.error?.message??null});if(args.includes('--test'))tap+='\n# '+name+'\n'+stdout;if(r.status!==0||counts.skipped||counts.cancelled)failed=true;
 console.log(JSON.stringify({name,exit:r.status,...counts}));}
try{
 for(const p of ['src','prisma','scripts','tests','docs/security','docs/api','public','package.json','package-lock.json','tsconfig.json','next-env.d.ts','eslint.config.mjs'])copy(p);
 for(const p of readdirSync(join(root,'postman')).filter(p=>p.endsWith('.postman_collection.json')||['IPS-Shared.template.json','auth-profiles.json','scripts'].includes(p)))copy('postman/'+p);
 for(const p of ['docs/reports/evidence/MAINTENANCE-STEP-05.3/preservation-before.json','docs/reports/evidence/MAINTENANCE-STEP-05/gate-results.json','docs/reports/evidence/SPRINT-5-QR-AUTHORIZATION/permission-contract-before.json'])copy(p);
 for(const s of ['02','03','04','05','05.1','05.2','05.2.1','05.3','05.4','05.4-CONTINUATION'])mkdirSync(join(dir,'docs/reports/evidence/MAINTENANCE-STEP-'+s),{recursive:true});
 for(const s of ['03','05'])mkdirSync(join(dir,'docs/reports/evidence/MAINTENANCE-MVP-'+s),{recursive:true});
 mkdirSync(join(dir,'archive/qr-postgres'),{recursive:true});for(const [target,link]of [[join(root,'node_modules'),join(dir,'node_modules')],[join(root,'archive/qr-postgres/pgsql'),join(dir,'archive/qr-postgres/pgsql')]]){symlinkSync(target,link,'junction');links.push(link);}
 for(const p of ['tests/maintenance/documentation-mvp.test.mjs','tests/maintenance/documentation-mvp-runner.mjs','scripts/sync-postman.mjs'])run('Syntax '+p,['--check',p]);
 run('Shared Postman sync',['scripts/sync-postman.mjs','--check']);
 run('Documentation contracts + actual Newman HTTP E2E',['--test','--test-concurrency=1','tests/maintenance/documentation-mvp.test.mjs'],{MAINTENANCE_DOC_HTTP:'1'});
 run('Relevant unchanged API/schema and shared documentation regressions',['--test','--test-concurrency=1','tests/maintenance/api-mvp.unit.test.mjs','tests/notifications/api.contracts.test.mjs','tests/postman/shared-environment.test.mjs','tests/allocation/openapi.test.mjs','tests/allocation/api-docs.test.mjs','tests/asset-qr/contracts.test.mjs']);
 for(const [key,path]of [['http','MAINTENANCE-MVP-05/http.json'],['runtime','MAINTENANCE-STEP-05.4-CONTINUATION/native-runtime-preflight.json'],['cleanup','MAINTENANCE-STEP-05.3/cleanup.json'],['httpCleanup','MAINTENANCE-MVP-03/http-cleanup.json']]){const p=join(dir,'docs/reports/evidence',path);if(existsSync(p))report[key]=JSON.parse(readFileSync(p,'utf8'));}
}finally{
 for(const x of readdirSync(join(dir,'archive')))if(x.startsWith('maintenance-step02-')&&existsSync(join(dir,'archive',x,'data/postmaster.pid')))throw Error('Owned cluster still running; snapshot preserved');
 for(const link of links.reverse())unlinkSync(link);
 if(dirname(resolve(dir))!==resolve(root,'archive')||!basename(dir).startsWith('maintenance-mvp05-'))throw Error('Unsafe cleanup');
 rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});report.snapshotRemoved=!existsSync(dir);report.generatedClientsRemovedWithSnapshot=report.snapshotRemoved;report.historicalEvidenceWritten=false;report.userProcessesStopped=false;
 writeFileSync(artifact,JSON.stringify(report,null,2)+'\n');writeFileSync(join(out,'tests.tap'),tap);
}
process.exitCode=failed?1:0;
