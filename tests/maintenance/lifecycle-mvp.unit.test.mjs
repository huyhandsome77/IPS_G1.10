import '../allocation/register.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {LifecycleInput,validateLifecycleLimits,SYNCHRONOUS_LIFECYCLE_LIMITS}=require('../../src/modules/maintenance/maintenance-lifecycle.types.ts');
const {MaintenanceLifecycleService}=require('../../src/modules/maintenance/maintenance-lifecycle.service.ts');
const good={reason:' Fixture ',expectedVersion:'1',expectedRevisionNo:1};
test('Lifecycle input rejects identity/state/budget overrides and noncanonical versions',()=>{
  assert.equal(LifecycleInput.parse(good).reason,'Fixture');
  for(const extra of [{reason:''},{reason:' '.repeat(5)},{reason:'x'.repeat(2001)},{expectedVersion:'1\n'},{expectedVersion:'01'},
    {expectedVersion:'9223372036854775808'},{expectedVersion:1},{expectedRevisionNo:0},{expectedRevisionNo:'1'},
    {actorId:'1'},{status:'ACTIVE'},{maxPairs:2000},{operationId:'1'},{assetId:'1'}]) assert.equal(LifecycleInput.safeParse({...good,...extra}).success,false);
});
test('Technical limits are copied/frozen and invalid duration/key/value configurations fail closed',()=>{
  const input={...SYNCHRONOUS_LIFECYCLE_LIMITS},copy=validateLifecycleLimits(input);input.maxPairs=9;
  assert.equal(copy.maxPairs,200);assert.ok(Object.isFrozen(copy));
  for(const patch of [{maxPairs:0},{maxSteps:Infinity},{maxDurationMs:30000},{statementTimeoutMs:26000},{extra:1}])
    assert.throws(()=>validateLifecycleLimits({...SYNCHRONOUS_LIFECYCLE_LIMITS,...patch}),e=>e.code==='INTERNAL_SERVER_ERROR');
});
test('Invalid commands never start a transaction or consult database credentials',async()=>{
  let started=0;const service=new MaintenanceLifecycleService({$transaction(){started++;throw Error('unexpected transaction');}});
  for(const method of ['pausePlan','resumePlan','endPlan']){
    await assert.rejects(service[method]({id:1n},0n,good),e=>e.code==='VALIDATION_ERROR');
    await assert.rejects(service[method]({id:1n},1n,{...good,status:'ACTIVE'}),e=>e.code==='VALIDATION_ERROR');
  }
  assert.equal(started,0);
});
