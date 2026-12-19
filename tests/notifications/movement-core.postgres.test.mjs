import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {movementFixture,received,refused} from './movement.fixture.mjs';
import {notificationTemplate} from './core.fixture.mjs';

test('Movement Core gate on real runtime: six complete emissions and authoritative policy parity before hooks',{
 skip:!process.env.NOTIFICATION_TEST_CLUSTER_URL&&'Requires explicit isolated Notification cluster',timeout:180000,
},async t=>{
 const f=await movementFixture(),observations=[];
 // Core-only state setup: after hooks exist, real business setup also emits.
 // Owner clears only that fixture header's rows before the standalone Core
 // checks; this is seed isolation, not proof of atomic workflow integration.
 const setupPending=f.pending,setupReceipt=f.receipt;
 f.pending=async(...args)=>{const value=await setupPending(...args);await f.admin.notification.deleteMany({where:{referenceId:BigInt(value.dto.id)}});return value;};
 f.receipt=async(...args)=>{const value=await setupReceipt(...args);await f.admin.notification.deleteMany({where:{referenceId:BigInt(args[1])}});return value;};
 const detail=(type,user,id)=>type==='TRANSFER'?f.service.detailTransfer(user.id,BigInt(id)):f.service.detailRecovery(user.id,BigInt(id));
 const emit=(type,suffix,id)=>f.runtime.$transaction(tx=>f.notifications.emitForBusinessEvent(tx,{eventType:type+'_'+suffix,referenceType:type,headerId:BigInt(id),actorId:suffix==='HANDOVER_PENDING'?f.creator.id:f.receiver(type).id}));
 const evaluate=(type,suffix,id,user)=>f.runtime.$transaction(async tx=>f.eligibility.evaluate(tx,user.id,await f.repository.lockAndFindBusinessReference(tx,BigInt(id)),type+'_'+suffix));
 async function change(user,permission,data,run){const rows=await f.admin.permissionScopeGrant.findMany({where:{userRole:{userId:user.id},rolePermission:{permission:{permissionCode:permission}}}});await f.admin.permissionScopeGrant.updateMany({where:{id:{in:rows.map(r=>r.id)}},data});try{return await run();}finally{for(const r of rows)await f.admin.permissionScopeGrant.update({where:{id:r.id},data:{isActive:r.isActive,revokedAt:r.revokedAt,expiresAt:r.expiresAt,createdAt:r.createdAt}});}}
 try{
  for(const type of ['TRANSFER','RECOVERY']){
   for(const suffix of ['HANDOVER_PENDING','RECEIVED','NOT_RECEIVED'])await t.test(type+'_'+suffix+' persists expected recipient/actor/template/V1 and retains first-read on duplicate',async()=>{
    const {dto}=await f.pending(type);if(suffix!=='HANDOVER_PENDING')await f.receipt(type,dto.id,suffix==='RECEIVED'?received:refused);
    const result=await emit(type,suffix,dto.id);assert.equal(result.status,'CREATED');
    const [row]=await f.rows(dto.id);assert.equal(row.recipientId,suffix==='HANDOVER_PENDING'?f.receiver(type).id:f.creator.id);
    assert.equal(row.actorId,suffix==='HANDOVER_PENDING'?f.creator.id:f.receiver(type).id);
    assert.equal(row.eventKey,`${type}:${dto.id}:${type}_${suffix}:V1`);assert.equal(row.referenceId,BigInt(dto.id));
    assert.deepEqual({title:row.title,message:row.message},notificationTemplate('ALLOCATION_'+suffix));
    await f.notifications.markRead(row.recipientId,row.id);const before=await f.rows(dto.id);
    assert.deepEqual(await emit(type,suffix,dto.id),{status:'DUPLICATE'});assert.deepEqual(await f.rows(dto.id),before);
    if(type==='RECOVERY'){
     const header=await f.admin.assetTransaction.findUniqueOrThrow({where:{id:BigInt(dto.id)},include:{items:true}});
     assert.equal(header.items[0].toCustodianId,null);assert.equal(header.expectedReceiverId,f.recoveryReceiver.id);
    }
   });
   await t.test(type+' PERSONAL designated receiver parity and independent missing/revoked/expired read/receive grants',async()=>{
    const {dto}=await f.pending(type),user=f.receiver(type),prefix='asset.'+type.toLowerCase();
    assert.equal((await detail(type,user,dto.id)).visibility,'PERSONAL');
    assert.equal((await evaluate(type,'HANDOVER_PENDING',dto.id,user)).status,'ELIGIBLE');
    for(const permission of [prefix+'.read',prefix+'.receive'])for(const data of [{isActive:false},{revokedAt:new Date()},{createdAt:new Date(Date.now()-60000),expiresAt:new Date(Date.now()-1000)}]){
     await change(user,permission,data,async()=>{assert.equal((await emit(type,'HANDOVER_PENDING',dto.id)).status,'SKIPPED');assert.equal((await evaluate(type,'HANDOVER_PENDING',dto.id,user)).reason,'RECIPIENT_PERMISSION_DENIED');});
    }
    assert.equal((await f.rows(dto.id)).length,0);
   });
   await t.test(type+' account missing/inactive/unmapped, ADMIN ceiling and read/receive scope mismatch do not bypass',async()=>{
    const {dto}=await f.pending(type),user=f.receiver(type),prefix='asset.'+type.toLowerCase();
    for(const [data,reason]of [[{isActive:false},'RECIPIENT_INACTIVE'],[{authUserId:null},'RECIPIENT_UNMAPPED']]){
     await f.admin.user.update({where:{id:user.id},data});try{assert.deepEqual(await emit(type,'HANDOVER_PENDING',dto.id),{status:'SKIPPED',reason});}finally{await f.admin.user.update({where:{id:user.id},data:{isActive:true,authUserId:user.authUserId}});}
    }
    assert.equal((await evaluate(type,'HANDOVER_PENDING',dto.id,{id:9223372036854775807n})).reason,'RECIPIENT_NOT_FOUND');
    const outsider=await f.user('core-'+type.toLowerCase()+'-outsider');await f.grant(outsider,prefix+'.read');await f.grant(outsider,prefix+'.receive','SELF');
    assert.equal((await detail(type,outsider,dto.id)).visibility,'FULL');
    const receive=type==='TRANSFER'?'receiptTransfer':'receiptRecovery';await assert.rejects(f.service[receive](outsider.id,BigInt(dto.id),received));
    assert.equal((await evaluate(type,'HANDOVER_PENDING',dto.id,outsider)).reason,'RECIPIENT_OUT_OF_SCOPE');
    const admin=await f.user('core-'+type.toLowerCase()+'-admin');await f.grant(admin,prefix+'.read','ALL',{},'ADMIN');
    assert.equal((await evaluate(type,'HANDOVER_PENDING',dto.id,admin)).reason,'RECIPIENT_PERMISSION_DENIED');
   });
   await t.test(type+' result creator FULL scope, outside scope and createdBy-only PERSONAL parity',async()=>{
    const {dto}=await f.pending(type);await f.receipt(type,dto.id,refused);const permission='asset.'+type.toLowerCase()+'.read';
    assert.equal((await detail(type,f.creator,dto.id)).visibility,'FULL');
    await change(f.creator,permission,{revokedAt:new Date()},async()=>{
     const grant=await f.grant(f.creator,permission,'DEPARTMENT',{departmentId:f.outside.id});
     try{await assert.rejects(detail(type,f.creator,dto.id),{code:type+'_NOT_FOUND'});assert.equal((await emit(type,'NOT_RECEIVED',dto.id)).reason,'RECIPIENT_OUT_OF_SCOPE');}finally{await f.admin.permissionScopeGrant.update({where:{id:grant.id},data:{revokedAt:new Date()}});}
     const personal=await f.grant(f.creator,permission,'SELF');
     try{await assert.rejects(detail(type,f.creator,dto.id),{code:type+'_NOT_FOUND'});assert.equal((await emit(type,'NOT_RECEIVED',dto.id)).reason,'RECIPIENT_OUT_OF_SCOPE');}finally{await f.admin.permissionScopeGrant.update({where:{id:personal.id},data:{revokedAt:new Date()}});}
    });
    observations.push({type,personalReceiver:true,fullCreator:true,independentPermissionChecks:true,createdByAloneDenied:true});
   });
   await t.test(type+' result post-reconcile CANCELLED is rejected',async()=>{
    const {dto}=await f.pending(type);await f.receipt(type,dto.id,refused);await f.service.reconcile(f.creator.id,BigInt(dto.id),{verifiedAtSource:true,observedCondition:'GOOD',note:'Fixture'});
    await assert.rejects(emit(type,'NOT_RECEIVED',dto.id),{code:'NOTIFICATION_EVENT_STATE_INVALID'});assert.equal((await f.rows(dto.id)).length,0);
   });
  }
  assert.equal((await f.verify()).profile.pass,true);
  if(process.env.NOTIFICATION_EVIDENCE_DIR)writeFileSync(join(process.env.NOTIFICATION_EVIDENCE_DIR,'movement-core-runtime.json'),JSON.stringify({runtimeIdentity:f.runtimeIdentity,stage10ProfilePass:true,observations,phase:'Standalone Core emission after genuine business state setup with owner fixture notification cleanup; not atomic workflow proof',sharedWrites:false},null,2)+'\n');
 }finally{await f.close();}
});
