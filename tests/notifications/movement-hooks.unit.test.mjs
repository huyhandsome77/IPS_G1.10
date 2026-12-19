import '../allocation/register.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MovementService,received,refused} from './movement.fixture.mjs';

function fixture(type,status='PENDING',emission={status:'CREATED',notificationId:'101'}){
 const calls=[],asset={id:2n,departmentId:1n,locationId:1n,custodianId:40n,lifecycleStatus:'IN_USE',conditionStatus:'GOOD',deletedAt:null};
 const item={id:1n,assetId:2n,transactionId:25n,fromDepartmentId:1n,fromLocationId:1n,fromCustodianId:40n,toDepartmentId:2n,toLocationId:3n,toCustodianId:type==='TRANSFER'?15n:null};
 const header={id:25n,transactionType:type,status,receiptResult:null,expectedReceiverId:15n,createdBy:10n,handoverBy:40n,expectedHandoverAt:new Date(),items:[item]};
 const tx={
  asset:{update:async({data})=>{calls.push('asset.write');Object.assign(asset,data);return asset;}},
  assetHistory:{create:async()=>{calls.push('history.write');}},
  assetTransactionItem:{update:async({data})=>{calls.push('item.write');Object.assign(item,data);return item;}},
  assetTransaction:{update:async({data})=>{calls.push('header.write');Object.assign(header,data);return header;}},
 };
 const db={$transaction:async(run,options)=>{assert.deepEqual(options,{isolationLevel:'ReadCommitted',maxWait:15000,timeout:60000});calls.push('begin');const result=await run(tx);calls.push('commit');return result;}};
 const policy={assertDelivererAuthorized:async()=>{},assertSourceAndDestinationCovered:()=>{}};
 const repo={lockHeader:async()=>{calls.push('header.lock');},lockAsset:async()=>{calls.push('asset.lock');},hasGlobalPendingConflict:async()=>false};
 const contexts=[];
 const emitter={async emitForBusinessEvent(client,context){assert.equal(client,tx);contexts.push(context);calls.push('emit');if(emission instanceof Error)throw emission;return emission;}};
 const service=new MovementService(db,policy,repo,emitter);
 service.getTransactionWithAccess=async()=>{calls.push('auth/post-check');return{transaction:header,access:{assets:{},transactions:{}}};};
 service.scopedAsset=async()=>({asset,access:{assets:{},transactions:{}}});
 service.validateTransferTargets=async()=>{};service.validateRecoveryTargets=async()=>{};
 service.mapTransactionsWithVisibility=async()=>{calls.push('mapper');return[{id:'25',status:header.status}];};
 return{service,calls,contexts,header};
}
for(const type of ['TRANSFER','RECOVERY']){
 const deliver=type==='TRANSFER'?'deliverTransfer':'deliverRecovery',receipt=type==='TRANSFER'?'receiptTransfer':'receiptRecovery';
 test(type+' deliver uses caller tx after writes/FULL post-check and before mapper; actor differs from handoverBy',async()=>{
  const f=fixture(type,'DRAFT');const dto=await f.service[deliver](13n,25n,{handoverBy:'40',expectedHandoverAt:'2026-12-21T02:00:00Z'});
  assert.deepEqual(f.contexts,[{eventType:type+'_HANDOVER_PENDING',referenceType:type,headerId:25n,actorId:13n}]);
  assert.ok(f.calls.indexOf('header.write')<f.calls.indexOf('emit'));assert.equal(f.calls[f.calls.indexOf('emit')-1],'auth/post-check');assert.ok(f.calls.indexOf('emit')<f.calls.indexOf('mapper'));assert.equal(f.calls.at(-1),'commit');assert.deepEqual(Object.keys(dto).sort(),['id','status']);
 });
 for(const dto of [received,refused])test(type+' '+dto.result+' wrapper emits once from shared receipt after complete writes',async()=>{
  const f=fixture(type);await f.service[receipt](15n,25n,dto);assert.equal(f.contexts.length,1);assert.equal(f.contexts[0].actorId,15n);assert.equal(f.contexts[0].eventType,type+'_'+dto.result);
  assert.ok(f.calls.indexOf('header.write')<f.calls.indexOf('emit'));assert.ok(f.calls.indexOf('emit')<f.calls.indexOf('mapper'));
  if(dto.result==='RECEIVED')assert.ok(f.calls.indexOf('history.write')<f.calls.indexOf('emit'));else{assert.equal(f.calls.includes('history.write'),false);assert.equal(f.header.status,'PENDING');}
 });
 test(type+' rejects invalid business state before emission; technical emitter failure propagates before mapper/commit',async()=>{
  const rejected=fixture(type,'DRAFT');await assert.rejects(rejected.service[receipt](15n,25n,received),{code:'INVALID_TRANSACTION_STATUS'});assert.equal(rejected.contexts.length,0);
  const error=new Error('Technical notification failure'),f=fixture(type,'PENDING',error);await assert.rejects(f.service[receipt](15n,25n,received),e=>e===error);assert.equal(f.calls.includes('mapper'),false);assert.equal(f.calls.includes('commit'),false);
 });
}
test('expected skip logs only enum event/reason and keeps business response unchanged',async()=>{
 const original=console.info,logs=[];console.info=(...args)=>logs.push(args);
 try{const f=fixture('RECOVERY','PENDING',{status:'SKIPPED',reason:'RECIPIENT_UNMAPPED'});await f.service.receiptRecovery(15n,25n,refused);assert.deepEqual(logs,[['[notification]',{eventType:'RECOVERY_NOT_RECEIVED',reason:'RECIPIENT_UNMAPPED'}]]);assert.equal(f.calls.at(-1),'commit');}finally{console.info=original;}
});
