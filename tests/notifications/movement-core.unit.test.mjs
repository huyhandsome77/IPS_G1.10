import '../allocation/register.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {NotificationService}=require('../../src/modules/notifications/notification.service.ts');
const {AuthoritativeNotificationRecipientPolicy}=require('../../src/modules/notifications/notification.policy.ts');
const {notificationTemplate}=require('../../src/modules/notifications/notification.templates.ts');
const {movementEventRecipient,approvedEventDefinition}=require('../../src/modules/notifications/notification.events.ts');
const now=new Date('2026-12-19T08:00:00Z');
export function movementReference(type,suffix){
 const result=suffix!=='HANDOVER_PENDING',ok=suffix==='RECEIVED';
 return {id:25n,transactionType:type,status:ok?'COMPLETED':'PENDING',receiptResult:result?suffix:null,
  createdBy:10n,expectedReceiverId:15n,handoverBy:40n,expectedHandoverAt:now,
  respondedBy:result?15n:null,respondedAt:result?now:null,receivedBy:ok?15n:null,receivedAt:ok?now:null,
  completedBy:ok?15n:null,completedAt:ok?now:null,
  items:[{id:1n,assetId:2n,transactionId:25n,toCustodianId:type==='TRANSFER'?15n:null}]};
}
function context(type,suffix){return{eventType:type+'_'+suffix,referenceType:type,headerId:25n,actorId:suffix==='HANDOVER_PENDING'?13n:15n};}
function harness(row){
 const inserted=[],tx={$queryRaw:async()=>[]};
 const repo={lockAndFindBusinessReference:async()=>row,insertIfAbsent:async(client,value)=>{assert.equal(client,tx);inserted.push(value);return{created:true,id:101n};}};
 const service=new NotificationService({$transaction(){throw Error('Nested transaction');}},repo,{evaluate:async(client,id)=>{assert.equal(client,tx);return{status:'ELIGIBLE',recipientId:id};}});
 return{tx,repo,service,inserted};
}
for(const type of ['TRANSFER','RECOVERY'])for(const suffix of ['HANDOVER_PENDING','RECEIVED','NOT_RECEIVED']){
 test(type+'_'+suffix+' completes real Core validator/recipient/template/insert boundary',async()=>{
  const row=movementReference(type,suffix),c=context(type,suffix),f=harness(row);
  assert.deepEqual(await f.service.emitForBusinessEvent(f.tx,c),{status:'CREATED',notificationId:'101'});
  const [value]=f.inserted;assert.equal(f.inserted.length,1);assert.equal(value.recipientId,suffix==='HANDOVER_PENDING'?15n:10n);
  assert.equal(value.actorId,c.actorId);assert.equal(value.referenceId,25n);assert.equal(value.eventKey,`${type}:25:${c.eventType}:V1`);
  assert.deepEqual({title:value.title,message:value.message},notificationTemplate('ALLOCATION_'+suffix));
  assert.deepEqual(approvedEventDefinition(c.eventType).permissions,suffix==='HANDOVER_PENDING'?[`asset.${type.toLowerCase()}.read`,`asset.${type.toLowerCase()}.receive`]:[`asset.${type.toLowerCase()}.read`]);
 });
 test(type+'_'+suffix+' rejects malformed persisted state, header, receiver, audit and actor',async()=>{
  const mutations=[r=>{r.id=26n;},r=>{r.transactionType=type==='TRANSFER'?'RECOVERY':'TRANSFER';},r=>{r.status='DRAFT';},r=>{r.expectedReceiverId=null;},r=>{r.expectedReceiverId=0n;},r=>{r.expectedReceiverId=-1n;},r=>{delete r.expectedReceiverId;},r=>{r.items=[];},r=>{r.items.push({...r.items[0]});},r=>{r.items[0].transactionId=26n;},r=>{r.handoverBy=null;},r=>{r.expectedHandoverAt=null;},r=>{r.items[0].toCustodianId=99n;}];
  if(suffix==='HANDOVER_PENDING')mutations.push(r=>{r.receiptResult='NOT_RECEIVED';},r=>{r.respondedBy=15n;r.respondedAt=now;},r=>{r.completedAt=now;});
  else mutations.push(r=>{r.respondedBy=99n;},r=>{r.respondedAt=null;},r=>{r.expectedReceiverId=99n;});
  if(suffix==='NOT_RECEIVED')mutations.push(r=>{r.status='CANCELLED';},r=>{r.status='COMPLETED';},r=>{r.receivedBy=15n;},r=>{r.completedAt=now;});
  if(suffix==='RECEIVED')mutations.push(r=>{r.receiptResult='NOT_RECEIVED';},r=>{r.receivedBy=99n;},r=>{r.receivedAt=null;},r=>{r.completedAt=null;});
  for(const mutate of mutations){const row=movementReference(type,suffix);mutate(row);const f=harness(row);await assert.rejects(f.service.emitForBusinessEvent(f.tx,context(type,suffix)));assert.equal(f.inserted.length,0);}
  for(const actorId of [0n,-1n,9223372036854775808n]){const f=harness(movementReference(type,suffix));await assert.rejects(f.service.emitForBusinessEvent(f.tx,{...context(type,suffix),actorId}));assert.equal(f.inserted.length,0);}
  if(suffix!=='HANDOVER_PENDING')assert.throws(()=>movementEventRecipient({...context(type,suffix),actorId:99n},movementReference(type,suffix)),{code:'NOTIFICATION_EVENT_STATE_INVALID'});
 });
}
test('Movement rejects unknown/mismatched contexts and missing references without notification',async()=>{
 for(const change of [{eventType:'UNKNOWN'},{referenceType:'RETIREMENT'},{referenceType:'ALLOCATION'},{headerId:0n},{recipientId:15n},{title:'override'}]){
  const f=harness(movementReference('TRANSFER','HANDOVER_PENDING'));
  await assert.rejects(f.service.emitForBusinessEvent(f.tx,{...context('TRANSFER','HANDOVER_PENDING'),...change}));assert.equal(f.inserted.length,0);
 }
 const f=harness(null);await assert.rejects(f.service.emitForBusinessEvent(f.tx,context('RECOVERY','RECEIVED')),{code:'NOTIFICATION_REFERENCE_NOT_FOUND'});
});
test('Movement dispatch uses only MovementPolicy and propagates technical errors and wrong-recipient outputs',async()=>{
 const row=movementReference('TRANSFER','HANDOVER_PENDING'),permissions=[];
 const tx={$queryRaw:async()=>[{id:15n,isActive:true,authUserId:'mapped'}],assetTransaction:{findFirst:async()=>({id:25n})}};
 const policy=new AuthoritativeNotificationRecipientPolicy({authorize(){throw Error('Allocation policy called');}},{authorize:async(_tx,_id,p)=>{permissions.push(p);return{assets:{},transactions:{}};}});
 assert.equal((await policy.evaluate(tx,15n,row,'TRANSFER_HANDOVER_PENDING')).status,'ELIGIBLE');
 assert.deepEqual(permissions,['asset.transfer.read','asset.transfer.receive']);
 const failure=new Error('Technical grant failure');
 const failed=new AuthoritativeNotificationRecipientPolicy(undefined,{authorize:async()=>{throw failure;}});
 await assert.rejects(failed.evaluate(tx,15n,row,'TRANSFER_HANDOVER_PENDING'),e=>e===failure);
 const f=harness(row);f.service=new NotificationService({},f.repo,{evaluate:async()=>({status:'ELIGIBLE',recipientId:99n})});
 await assert.rejects(f.service.emitForBusinessEvent(f.tx,context('TRANSFER','HANDOVER_PENDING')),{code:'NOTIFICATION_ELIGIBILITY_INVALID'});assert.equal(f.inserted.length,0);
});
