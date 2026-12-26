import '../allocation/register.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {Prisma} from '@prisma/client';
import {parseArgs,readCheckpoint,writeCheckpoint,checkpointLock,EXIT} from '../../scripts/run-maintenance-scheduler.mjs';
const require=createRequire(import.meta.url);
const types=require('../../src/modules/maintenance/maintenance-scheduler.types.ts');
const {MaintenanceSchedulerService:Service,schedulerError}=require('../../src/modules/maintenance/maintenance-scheduler.service.ts');
const state={afterId:'0',throughId:'9223372036854775807',finished:false,hadFailure:false,hadBacklog:false,businessDate:'2026-12-24'};
test('Finite strict operational options and canonical BIGINT checkpoint state',()=>{
 assert.equal(types.SchedulerOptions.parse({}).batchSlots,100);
 for(const v of [{pageSize:51},{batchSlots:101},{runSlots:0},{runMs:120001},{retries:2},{actorId:'1'}])assert.equal(types.SchedulerOptions.safeParse(v).success,false);
 for(const v of [{afterId:'01'},{afterId:'1\n'},{throughId:'9223372036854775808'},{afterId:'2',throughId:'1'},{finished:'false'},{businessDate:'2027-02-29'},{extra:true}])assert.equal(types.SchedulerState.safeParse({...state,...v}).success,false);
});
test('CLI flags reject duplicate, unknown, noncanonical and actor/target overrides',()=>{
 assert.deepEqual(parseArgs(['--batch-slots','50','--max-plans','3']).config,{batchSlots:50,maxPlans:3});
 for(const args of [['--page-size'],['--actor','1'],['--retries','1','--retries','0'],['--run-slots','1\n'],['--run-ms','1e3'],['--force','true'],['toString','1']])assert.throws(()=>parseArgs(args));
 assert.deepEqual(EXIT,{COMPLETE:0,HAS_BACKLOG:2,PARTIAL_FAILURE:3,STOPPED:1});
});
test('Checkpoint atomic replacement, exact binding and lock exclusion',()=>{
 const dir=mkdtempSync(join(tmpdir(),'maintenance-scheduler-unit-')),file=join(dir,'state.json'),binding={version:1,stage:12,target:'synthetic'};
 try{assert.equal(readCheckpoint(file,binding,v=>types.SchedulerState.parse(v)),null);
  writeCheckpoint(file,binding,state);const unlock=checkpointLock(file);try{assert.throws(()=>checkpointLock(file),e=>e.code==='CHECKPOINT_LOCKED');}finally{unlock();}
  writeCheckpoint(file,binding,{...state,afterId:'2'});assert.equal(readCheckpoint(file,binding,v=>types.SchedulerState.parse(v)).afterId,'2');assert.ok(!existsSync(file+'.lock'));
  assert.throws(()=>readCheckpoint(file,{...binding,stage:11},v=>v),e=>e.code==='CHECKPOINT_MISMATCH');
  writeFileSync(file,'{broken');assert.throws(()=>readCheckpoint(file,binding,v=>v),e=>e.code==='CHECKPOINT_INVALID');
  writeFileSync(file,'{"binding":{},"binding":{},"state":{}}\n');assert.throws(()=>readCheckpoint(file,binding,v=>v),e=>e.code==='CHECKPOINT_INVALID');
  writeCheckpoint(file,binding,{...state,afterId:'bad'});assert.throws(()=>readCheckpoint(file,binding,v=>types.SchedulerState.parse(v)),e=>e.code==='CHECKPOINT_INVALID');
  assert.ok(!readFileSync(file,'utf8').includes('postgresql:'));
 }finally{if(dirname(resolve(dir))!==resolve(tmpdir()))throw Error('Unowned cleanup');rmSync(dir,{recursive:true});}
});
test('Only rollback-safe serialization/deadlock failures receive bounded technical retry',()=>{
 const e=(code,sql)=>new Prisma.PrismaClientKnownRequestError('Synthetic sensitive message',{code,clientVersion:'6.19.3',meta:{code:sql}});
 for(const error of [e('P2034'),e('P2010','40001'),e('P2010','40P01')])assert.equal(schedulerError(error).transient,true);
 for(const sql of ['23503','23514','42501'])assert.deepEqual(schedulerError(e('P2010',sql)),{code:'DB_'+sql,transient:false});
 assert.equal(schedulerError(e('P1001')).transient,false);assert.deepEqual(schedulerError(new Error('token=synthetic')),{code:'SCHEDULER_PLAN_FAILED',transient:false});
});
test('Invalid inputs and rejected preflight never start business DB transaction',async()=>{
 let transactions=0,preflight=0;const db={$transaction(){transactions++;throw Error('unexpected');}};
 assert.throws(()=>new Service(db),e=>e.code==='AUTHORIZATION_NOT_CONFIGURED');
 const s=new Service(db,async()=>{preflight++;throw Error('preflight denied');});
 await assert.rejects(s.run({actorId:'1'}));assert.equal(preflight,0);
 await assert.rejects(s.run());assert.equal(preflight,1);assert.equal(transactions,0);
});
