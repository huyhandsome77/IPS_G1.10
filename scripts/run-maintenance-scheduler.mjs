// Local-only external-scheduler entry. No .env loading, migration/provisioning,
// shared target fallback, web timer, or HTTP endpoint.
import {PrismaClient} from '@prisma/client';
import Module,{createRequire} from 'node:module';
import {readFileSync,writeFileSync,openSync,closeSync,fsyncSync,renameSync,unlinkSync,mkdirSync,realpathSync,lstatSync,existsSync} from 'node:fs';
import {resolve,dirname,join,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {resolveResumeLocalTarget,verifyResumeLocal} from './verify-maintenance-resume-local.mjs';
import {loadResumeMigrationPlan,resumeManifest} from '../prisma/maintenance-resume-deployment-safety.mjs';
const require=createRequire(import.meta.url),root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const stop=code=>{const e=new Error('Scheduler stopped; sensitive details hidden.');e.code=code;throw e;};
export const EXIT=Object.freeze({COMPLETE:0,HAS_BACKLOG:2,PARTIAL_FAILURE:3,STOPPED:1});
export function parseArgs(args){
  if(args.length===1&&args[0]==='--help')return{help:true};
  const names={'--page-size':'pageSize','--batch-slots':'batchSlots','--run-slots':'runSlots','--max-plans':'maxPlans','--run-ms':'runMs','--retries':'retries'},config={},seen=new Set();let statePath;
  for(let i=0;i<args.length;i+=2){const k=args[i],v=args[i+1];if(seen.has(k)||v===undefined||!Object.hasOwn(names,k)&&k!=='--state')stop('ARGUMENT_INVALID');seen.add(k);
    if(k==='--state'){statePath=v;continue;}if(!/^(?:0|[1-9][0-9]*)$/.test(v)||!/^[0-9]+$/.test(v)||!Number.isSafeInteger(Number(v)))stop('ARGUMENT_INVALID');config[names[k]]=Number(v);}
  return{config,statePath};
}
export function loadScheduler(){
  // Existing TypeScript compiler, local tooling only; no new dependency or
  // generated output. Restrict the temporary loader to this repository's src.
  const ts=require('typescript'),previous=Module._extensions['.ts'];
  Module._extensions['.ts']=(module,filename)=>{
    const rel=relative(join(root,'src'),filename);
    if(rel.startsWith('..')||isAbsolute(rel)){if(previous)return previous(module,filename);stop('TYPESCRIPT_MODULE_REJECTED');}
    const r=ts.transpileModule(readFileSync(filename,'utf8'),{fileName:filename,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}});
    module._compile(r.outputText,filename);
  };
  try{return{...require('../src/modules/maintenance/maintenance-scheduler.service.ts'),...require('../src/modules/maintenance/maintenance-scheduler.types.ts')};}
  finally{if(previous)Module._extensions['.ts']=previous;else delete Module._extensions['.ts'];}
}
export function targetBinding(target,plan){
  return{version:1,stage:12,host:'127.0.0.1',port:54329,database:target.marker.database,systemIdentifier:target.marker.systemIdentifier,
    runtime:'ips_app_runtime_v1',schema:createHash('sha256').update(JSON.stringify(plan.checksums)).digest('hex'),profile:resumeManifest().profileSha256};
}
export function stateLocation(binding,requested){
  const base=join(root,'archive','maintenance-scheduler-state');
  mkdirSync(base,{recursive:true});
  if(realpathSync(base)!==base)stop('CHECKPOINT_PATH_INVALID');
  const name=createHash('sha256').update(JSON.stringify(binding)).digest('hex').slice(0,24)+'.json';
  const file=resolve(requested??join(base,name));
  // A single local directory: no tracked paths, directory traversal or links.
  if(dirname(file)!==base||!file.endsWith('.json')||existsSync(file)&&lstatSync(file).isSymbolicLink())stop('CHECKPOINT_PATH_INVALID');
  return file;
}
export function readCheckpoint(file,binding,parse){
  if(!existsSync(file))return null;
  if(lstatSync(file).isSymbolicLink()||lstatSync(file).size>16384)stop('CHECKPOINT_INVALID');
  let data;try{const text=readFileSync(file,'utf8');data=JSON.parse(text);if(JSON.stringify(data)+'\n'!==text)stop('CHECKPOINT_INVALID');}catch{stop('CHECKPOINT_INVALID');}
  if(!data||Object.keys(data).sort().join(',')!=='binding,state'||JSON.stringify(data.binding)!==JSON.stringify(binding))stop('CHECKPOINT_MISMATCH');
  try{return parse(data.state);}catch{stop('CHECKPOINT_INVALID');}
}
export function writeCheckpoint(file,binding,state){
  const temp=file+'.'+randomUUID()+'.tmp';let fd;
  try{fd=openSync(temp,'wx',0o600);writeFileSync(fd,JSON.stringify({binding,state})+'\n');fsyncSync(fd);closeSync(fd);fd=undefined;renameSync(temp,file);}
  finally{if(fd!==undefined)closeSync(fd);if(existsSync(temp))unlinkSync(temp);}
}
export function checkpointLock(file){
  const lock=file+'.lock';let fd;
  try{fd=openSync(lock,'wx',0o600);}catch{stop('CHECKPOINT_LOCKED');}
  try{writeFileSync(fd,JSON.stringify({pid:process.pid,createdAt:new Date().toISOString()})+'\n');closeSync(fd);}
  catch(error){closeSync(fd);unlinkSync(lock);throw error;}
  return()=>unlinkSync(lock);
}
export async function main(args=process.argv.slice(2),env=process.env){
  const options=parseArgs(args);
  if(options.help){console.log('Local stage12 Maintenance scheduler: node scripts/run-maintenance-scheduler.mjs [--state <archive/maintenance-scheduler-state/name.json>] [--page-size 1..50] [--batch-slots 1..100] [--run-slots 1..2000] [--max-plans 1..200] [--run-ms 1..120000] [--retries 0..1]. Explicit MAINTENANCE_RESUME_REVIEW_* configuration required.');return EXIT.COMPLETE;}
  const target=resolveResumeLocalTarget(env),binding=targetBinding(target,loadResumeMigrationPlan(root));
  const {MaintenanceSchedulerService,SchedulerState,SchedulerOptions,schedulerInput}=loadScheduler();
  const config=schedulerInput(SchedulerOptions,options.config),file=stateLocation(binding,options.statePath),unlock=checkpointLock(file);
  let runtime;
  try{
    const state=readCheckpoint(file,binding,value=>schedulerInput(SchedulerState,value));
    runtime=new PrismaClient({datasourceUrl:target.runtime.toString(),log:[]});
    const service=new MaintenanceSchedulerService(runtime,()=>verifyResumeLocal({env,root}));
    const result=await service.run(config,state,async next=>writeCheckpoint(file,binding,next));
    console.log(JSON.stringify(result));return EXIT[result.status];
  }finally{try{if(runtime)await runtime.$disconnect();}finally{unlock();}}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().then(code=>{process.exitCode=code;}).catch(error=>{
  const safe=new Set(['LOCAL_TARGET_REQUIRED','LOCAL_TARGET_MISMATCH','UNSAFE_RUNTIME','HISTORY_CONFLICT','CATALOG_DRIFT','RESUME_SECURITY_DRIFT',
    'RESUME_PROFILE_DRIFT','RESUME_SOURCE_DRIFT','RESUME_CHAIN_MISMATCH','ARGUMENT_INVALID','SCHEDULER_INPUT_INVALID','CHECKPOINT_LOCKED','CHECKPOINT_INVALID','CHECKPOINT_MISMATCH','CHECKPOINT_PATH_INVALID']);
  console.error(JSON.stringify({status:'STOPPED',code:safe.has(error?.code)?error.code:'SCHEDULER_STOPPED',message:'Scheduler stopped; sensitive details hidden.'}));process.exitCode=EXIT.STOPPED;
});
